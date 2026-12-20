import {z} from "zod";
import { request } from "./api";

const versionSummary = z.object({
  version:z.string(), version_number:z.number().int().positive(), title:z.string(), created:z.number(),
});
const count = z.number().int().nonnegative();
const likes = z.object({like_count:count, liked:z.boolean()});
export type VersionSummary = z.infer<typeof versionSummary>;
export const game = versionSummary.extend({
  id:z.string(), description:z.string(), reason:z.string(),
  author_nickname:z.string().nullable(), cover_url:z.string().nullable(), hide_request:z.string().nullable().optional(),
  state:z.enum(["uploading","draft","pending","approved","rejected"]),
  live:z.boolean(), expired:z.boolean().optional(), history:versionSummary.array().optional(),
  play_count:count.default(0), like_count:count.default(0), liked:z.boolean().default(false),
});
export type Game = z.infer<typeof game>;
export type GameDetails = Pick<Game,"title"|"description"> & {cover?:string|null};
export const editDetails = (user:string,version:string,data:GameDetails) =>
  request("games/versions/"+version+"/details",game,"POST",data,user);
const entry = z.object({
  name:z.string(), value:z.number(), rank:z.number().nullable(),
  avatar:z.string().regex(/^\/(xiaohuanong\/[a-z]+\.webp|api\/v1\/games\/[a-f0-9]{32}\/ranking-avatar\/[a-f0-9]{32})$/).optional(),
});
const board = z.object({
  entries:z.array(entry), mine:entry.nullable(), avatarShared:z.boolean().default(false)
});
export const shareRankingAvatar = (game:PlayedGame,user:string,shared:boolean) =>
  request("games/"+game.id+"/ranking-avatar",z.object({shared:z.boolean()}),"PUT",{version:game.version,shared},user);
export type GameView = "all" | "mine" | "review" | "manage";
export type GameSort = "latest" | "popular";
const gamePage = z.object({items:game.array(), total:z.number(), page:z.number(), size:z.number()});
export function listGames(view:GameView, page:number, user?:string, sort:GameSort="latest") {
  const path=view==="all"?"games":"games/versions";
  const filter=view==="review" || view==="manage" ? "&"+view+"=true" :
    view==="all" && sort==="popular" ? "&sort=popular" : "";
  return request(path+"?page="+page+filter,gamePage,"GET",undefined,view==="all"?undefined:user);
}
export const setGameLike = (game:PlayedGame,user:string,liked:boolean) =>
  request("games/"+game.id+"/like",likes,"PUT",{version:game.version,liked},user);
export const recordPlay = (game:PlayedGame) =>
  request("games/"+game.id+"/plays",z.object({play_count:count}),"POST",{version:game.version});
export const localPreview = (user:string) => request("games/local-preview",
  z.object({base:z.string().url(),extensions:z.array(z.string())}),"GET",undefined,user);
export async function loadGame(id:string,mode:"game"|"play"|"preview") {
  const launch = await request(mode==="game" ? "games/"+encodeURIComponent(id)+"/launch" :
    "games/versions/"+encodeURIComponent(id)+"/launch"+(mode==="play"?"?latest=true":""),
  z.object({url:z.string().url(), game}));
  // An old preview link may point to a version that has since gone live.
  if (mode==="preview") launch.game.live=false;
  return launch;
}
export const decide = (user:string,v:string,action:string,reason="") =>
  ["submit","finish","withdraw","request_hide","cancel_hide"].includes(action) ?
    request("games/versions/"+v+"/author?action="+action,game,"POST",{reason},user) :
    request("games/versions/"+v+"/review",game,"POST",{action,reason},user);
export const removeVersion = (user:string,item:Game) =>
  request("games/versions/"+item.version+"?state="+item.state,z.object({deleted:z.literal(true)}),"DELETE",undefined,user);
export const uploadProgress = (user:string,v:string) =>
  request("games/versions/"+v+"/progress",z.array(z.object({
    path:z.string(),size:z.number(),offset:z.number(),complete:z.boolean(),
    sha256:z.string().nullish(),prefix:z.string().nullish()
  })),"GET",undefined,user);
export const rankings = (id:string,kind:string) => request("games/"+id+"/rankings?kind="+kind,board);
export const submitScore = (g:Pick<Game,"id"|"version">,user:string,data:object) =>
  request("games/"+g.id+"/scores",z.object({best:z.number()}),"POST",{...data,version:g.version},user);

export type PlayedGame = Pick<Game,"id"|"version">;
const key = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
export const achievementInput = z.object({
  id:key,
  title:z.string().trim().min(1).max(40),
  description:z.string().trim().max(120).default(""),
});
const percent = z.number().int().min(0).max(100);
export const progressInput = achievementInput.extend({progress:percent});
const achievement = z.object({id:z.string(),title:z.string(),description:z.string()});
const earned = achievement.extend({unlockedAt:z.number()});
const pending = achievement.extend({progress:percent});
export const achievements = (id:string,user:string) =>
  request("games/"+id+"/achievements",z.object({entries:earned.array(),inProgress:pending.array().default([])}),"GET",undefined,user);
export const unlockAchievement = (game:PlayedGame,user:string,data:z.infer<typeof achievementInput> & {progress?:number}) =>
  request("games/"+game.id+"/achievements",z.object({newlyUnlocked:z.boolean(),achievement:z.union([earned,pending])}),
    "POST",{...data,version:game.version},user);

const playerPath = (game:PlayedGame,feature:string)=>`games/${game.id}/${feature}?version=${game.version}`;
export const gameProfile = (game:PlayedGame,user:string) =>
  request(playerPath(game,"profile"),z.object({nickname:z.string(),avatar:z.string().nullable()}),"GET",undefined,user);
export const loadCloud = (game:PlayedGame,user:string) =>
  request(playerPath(game,"cloud"),z.object({value:z.unknown(),revision:z.number(),updatedAt:z.number().nullable()}),"GET",undefined,user);
export const saveCloud = (game:PlayedGame,user:string,revision:number,value:unknown) =>
  request("games/"+game.id+"/cloud",z.object({revision:z.number(),updatedAt:z.number()}),
    "PUT",{version:game.version,revision,value},user);
export const gameStats = (game:PlayedGame,user:string) =>
  request(playerPath(game,"stats"),z.object({
    stats:z.record(z.string(),z.number()),seconds:z.number(),cloudUpdatedAt:z.number().nullable(),
  }),"GET",undefined,user);
export const statInput = z.object({key,value:z.number().int().positive().max(2147483647)});
export const addStat = (game:PlayedGame,user:string,data:z.infer<typeof statInput>) =>
  request("games/"+game.id+"/stats",z.object({value:z.number()}),"POST",{...data,version:game.version},user);
export const playPulse = (game:PlayedGame,user:string,session:string,action:"start"|"tick"|"stop") =>
  request("games/"+game.id+"/play-time",z.object({seconds:z.number()}),
    "POST",{version:game.version,session,action},user,action==="stop");
