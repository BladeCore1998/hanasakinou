import {z} from "zod";
import { request } from "./api";

const versionSummary = z.object({
  version:z.string(), version_number:z.number().int().positive(), title:z.string(), created:z.number(),
});
export type VersionSummary = z.infer<typeof versionSummary>;
export const game = versionSummary.extend({
  id:z.string(), description:z.string(), reason:z.string(),
  author_nickname:z.string().nullable(), cover_url:z.string().nullable(), hide_request:z.string().nullable().optional(),
  state:z.enum(["uploading","draft","pending","approved","rejected"]),
  live:z.boolean(), expired:z.boolean().optional(), history:versionSummary.array().optional(),
});
export type Game = z.infer<typeof game>;
export type GameDetails = Pick<Game,"title"|"description"> & {cover?:string|null};
export const editDetails = (user:string,version:string,data:GameDetails) =>
  request("games/versions/"+version+"/details",game,"POST",data,user);
const entry = z.object({
  name:z.string(), value:z.number(), rank:z.number().nullable()
});
const board = z.object({
  entries:z.array(entry), mine:entry.nullable()
});
export type GameView = "all" | "mine" | "review" | "manage";
const gamePage = z.object({items:game.array(), total:z.number(), page:z.number(), size:z.number()});
export function listGames(view:GameView, page:number, user?:string) {
  const path=view==="all"?"games":"games/versions";
  const filter=view==="review" || view==="manage" ? "&"+view+"=true" : "";
  return request(path+"?page="+page+filter,gamePage,"GET",undefined,view==="all"?undefined:user);
}
export const localPreview = (user:string) => request("games/local-preview",
  z.object({base:z.string().url(),extensions:z.array(z.string())}),"GET",undefined,user);
export const loadGame = (id:string,mode:"game"|"play"|"preview") =>
  request(mode==="game" ? "games/"+encodeURIComponent(id)+"/launch" :
    "games/versions/"+encodeURIComponent(id)+"/launch"+(mode==="play"?"?latest=true":""),
  z.object({url:z.string().url(), game}));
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
