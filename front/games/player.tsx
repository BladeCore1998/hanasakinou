"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { z } from "zod";
import { ArrowLeft, Maximize, Medal, RotateCcw, Share2, Trophy, X } from "lucide-react";
import { Account } from "@/components/account";
import { useViewer } from "@/services/api";
import {
  achievementInput, achievements, addStat, gameProfile, gameStats, loadCloud, loadGame, playPulse,
  progressInput, rankings, recordPlay, saveCloud, shareRankingAvatar, statInput, submitScore, unlockAchievement, type Game,
} from "@/services/games";
import { GameLike } from "./like";
import { GameShare } from "./share";
import { GameLoading, useGameLoading } from "./loading";
import { achievementKey, confirmProfile, fallbackAvatar, gameRankings, MyAchievements, statsKey, usePlayTime } from "./player-data";

const score = z.object({
  value:z.number().int().positive(), kind:z.enum(["score","speed"]), nickname:z.string().max(12).optional()
});
export function Frame({game,url,user,unavailable,login,paused=false,onReady}:{
  game:Pick<Game,"title"|"live"|"id"|"version">;url:string;user?:string|null;unavailable:boolean;login:()=>void;paused?:boolean;onReady?:()=>void
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const previewSave = useRef<string|null>(null);
  const loading = useGameLoading(frame);
  useEffect(()=>{
    if (loading === null && game.live) onReady?.();
  },[loading,game.live,onReady]);
  const origin = new URL(url).origin;
  const cloud = useRef({revision:0,busy:false});
  const consent = useRef<HTMLDialogElement>(null);
  const permission = useRef<Promise<boolean>|null>(null);
  const [asking,setAsking] = useState(false);
  const playSession = usePlayTime(game,user,game.live && !loading && !paused && !asking);
  const {mutate:refresh} = useSWRConfig();
  const [notice,setNotice] = useState<{title:string}|null>(null);
  useEffect(()=>{
    if (!notice) return;
    const timer = setTimeout(()=>setNotice(null),3500);
    return ()=>clearTimeout(timer);
  },[notice]);
  useLayoutEffect(()=>{
    if (origin === window.location.origin) return;
    let active = true;
    let lastWrite = 0;
    let count = 0;
    let windowStart = Date.now();
    async function invoke(method:string,payload:Record<string,unknown>) {
      if (method==="session") return {loggedIn:!!user, unavailable, live:game.live};
      if (method==="login") { if (!user) login(); return; }
      if (method==="saveProgress" || method==="loadProgress") {
        const key = "hana:progress:"+game.version+":"+(user ?? "local:guest");
        if (method==="loadProgress") {
          const data = game.live ? localStorage.getItem(key) : previewSave.current;
          return data === null ? null : JSON.parse(data);
        }
        const data = JSON.stringify(payload.value);
        if (!data || data.length>16384) throw Error("存档须为不超过 16384 个字符的 JSON");
        if (game.live) localStorage.setItem(key,data);
        else previewSave.current = data;
        return;
      }
      if (method==="rankings") {
        if (!game.live) return {entries:[],mine:null};
        return gameRankings(game.id,payload.kind==="speed"?"speed":"score",payload.avatars===true);
      }
      if (method==="getProfile") {
        if (!user || !game.live || !consent.current) return null;
        if (!permission.current) {
          setAsking(true);
          permission.current=confirmProfile(consent.current).finally(()=>setAsking(false));
        }
        if (!await permission.current || !active) return null;
        const profile=await gameProfile(game,user);
        return {nickname:profile.nickname,avatar:profile.avatar ?? await fallbackAvatar(user)};
      }
      if (method==="loadCloud" || method==="saveCloud") {
        if (!user || !game.live) throw Error("请登录后在已发布的游戏中使用云存档");
        if (cloud.current.busy) throw Error("正在同步云存档，请稍后再试");
        cloud.current.busy=true;
        try {
          if (method==="loadCloud") {
            const saved = await loadCloud(game,user);
            cloud.current.revision=saved.revision;
            return saved.value;
          }
          const encoded=JSON.stringify(payload.value);
          if (!encoded || new TextEncoder().encode(encoded).length>65536) throw Error("云存档须为不超过 64 KiB 的 JSON");
          const saved = await saveCloud(game,user,cloud.current.revision,JSON.parse(encoded));
          cloud.current.revision=saved.revision;
          void refresh(statsKey(game,user));
          return saved;
        } finally { cloud.current.busy=false; }
      }
      if (method==="stats" || method==="playTime") {
        if (!user || !game.live) return method==="stats" ? {} : 0;
        if (method==="playTime" && playSession.current) {
          return (await playPulse(game,user,playSession.current,"tick")).seconds;
        }
        const summary=await gameStats(game,user);
        return method==="stats" ? summary.stats : summary.seconds;
      }
      if (method==="addStat") {
        if (!user || !game.live) throw Error("请登录后在已发布的游戏中提交统计");
        const result = await addStat(game,user,statInput.parse(payload));
        void refresh(statsKey(game,user));
        return result;
      }
      if (method==="achievements") {
        if (!user || !game.live) return {entries:[],inProgress:[]};
        return achievements(game.id,user);
      }
      if (method==="unlockAchievement" || method==="setAchievementProgress") {
        if (!user || !game.live) throw Error("请登录后在已发布的游戏中解锁成就");
        const data = method==="unlockAchievement" ? achievementInput.parse(payload) :
          progressInput.parse({...payload,title:payload.title ?? (typeof payload.id==="string" ? payload.id.slice(0,40) : undefined)});
        const result = await unlockAchievement(game,user,data);
        if (active) {
          if (result.newlyUnlocked) setNotice(result.achievement);
          void refresh(achievementKey(game.id,user));
        }
        return result;
      }
      if (!user || !game.live) throw Error("请登录后在已发布的游戏中提交成绩");
      if (method==="score") {
        if (Date.now()-lastWrite<1000) throw Error("提交过于频繁");
        lastWrite=Date.now();
        return submitScore(game,user,score.parse(payload));
      }
      throw Error("游戏未开放此功能");
    }
    function receive(event:MessageEvent) {
      const target = frame.current?.contentWindow;
      // Sandboxed community games have opaque origins. Reply only to the caller's port.
      if (!target || event.source!==target || event.origin!=="null") return;
      const port = event.ports[0];
      if (!port) return;
      const msg = event.data;
      if (msg?.channel!=="hana:game:1" || !Number.isSafeInteger(msg.id) || typeof msg.method!=="string") return;
      if (Date.now()-windowStart>10000) {windowStart=Date.now(); count=0;}
      if (++count>40) return send({error:"SDK 调用过于频繁，请稍后重试"});
      function send(reply:object) {
        if (active) port.postMessage(reply);
        port.close();
      }
      void invoke(msg.method,msg.payload ?? {}).then(result=>send({result}),err=>send({
        error:err instanceof Error && !(err instanceof z.ZodError) ? err.message : "SDK 参数无效"
      }));
    }
    window.addEventListener("message",receive);
    return ()=>{active=false; window.removeEventListener("message",receive);};
  },[game,origin,user,login,unavailable,refresh,playSession]);
  return <div className="gh-stage" aria-busy={!!loading && loading.state!=="error"}>
    {loading && <GameLoading progress={loading}/>}
    <iframe ref={frame} title={game.title} src={url} referrerPolicy="origin"
      sandbox="allow-scripts"/>
    {game.live && user && <dialog ref={consent} className="gh-sheet gh-consent" aria-label="游戏资料授权">
      <h2>允许使用昵称和头像？</h2>
      <p>《{game.title}》请求读取你的昵称和头像。授权只在本次游玩中有效。</p>
      <div className="gh-actions">
        <button onClick={()=>consent.current?.close("deny")}>拒绝</button>
        <button onClick={()=>consent.current?.close("allow")}>允许本次使用</button>
      </div>
    </dialog>}
    {notice && <div className="gh-unlocked" role="status">
      <Medal/><div><small>解锁成就</small><strong>{notice.title}</strong></div>
    </div>}
  </div>;
}

function RankPhoto({src}:{src?:string}) {
  const [failed,setFailed]=useState("");
  return <Image alt="" className="gh-rank-photo" width={36} height={36} unoptimized
    src={src && src!==failed ? src : "/xiaohuanong/hello.webp"} onError={()=>setFailed(src??"")}/>;
}

function CommunityRanks({game,user,uploaded}:{game:Game;user?:string|null;uploaded:boolean}) {
  const [kind,setKind] = useState("score");
  const [pending,setPending]=useState<boolean|null>(null);
  const [notice,setNotice]=useState("");
  const {data,error,mutate} = useSWR(["board",game.id,kind,user],()=>rankings(game.id,kind),{dedupingInterval:0});
  async function share(checked:boolean) {
    if (!user || pending!==null) return;
    setPending(checked);
    setNotice("");
    try {
      await shareRankingAvatar(game,user,checked);
      await mutate();
    } catch {setNotice("头像设置暂未更新，请重试。");}
    finally {setPending(null);}
  }
  return <>
    <h2>社区排行榜</h2>
    <p>由游戏自行报分，未经官方验分。</p>
    <div className="gh-actions">{["score","speed"].map(k=>
      <button key={k} disabled={pending!==null} aria-pressed={k===kind} onClick={()=>setKind(k)}>{k==="score"?"最高分":"最短用时 · 毫秒"}</button>)}</div>
    {error ? "榜单暂不可用" : !data ? "读取中…" : <>
      {user && uploaded && <label className="gh-rank-sharing">
        <input type="checkbox" checked={pending??data.avatarShared} disabled={pending!==null} onChange={e=>void share(e.currentTarget.checked)}/>
        在本游戏的两个排行榜公开我的当前头像
      </label>}
      {notice && <p role="alert">{notice}</p>}
      {data.mine && <p className="gh-rank-me"><RankPhoto src={data.mine.avatar}/>我的最佳　{data.mine.value}</p>}
      {!data.entries.length && <p>还没有成绩</p>}
      <ol className="gh-ranking">{data.entries.map(e=><li key={e.rank}>
        <span>{e.rank}</span><RankPhoto src={e.avatar}/><b>{e.name}</b><strong>{e.value}</strong>
      </li>)}</ol>
    </>}
  </>;
}

export function Player({version,mode,moderation=false}:{version:string;mode:"game"|"play"|"preview";moderation?:boolean}) {
  const {data:viewer,error:offline} = useViewer();
  const {data,error,isValidating,mutate} = useSWR(viewer || offline ? ["launch",mode,version,viewer?.username] : null,()=>loadGame(version,mode),
    {shouldRetryOnError:false,revalidateOnFocus:false,revalidateOnReconnect:false,dedupingInterval:0});
  const [panel,setPanel] = useState<"login"|"rank"|"achievements"|"share"|null>(null);
  const [run,setRun] = useState(0);
  const counted = useRef<number|null>(null);
  const [plays,setPlays] = useState(0);
  const onReady = useCallback(()=>{
    // Signing in remounts the iframe but doesn't start a new play.
    if (!data?.game.live || moderation || counted.current===run) return;
    counted.current=run;
    void recordPlay(data.game).then(({play_count})=>setPlays(n=>Math.max(n,play_count))).catch(()=>{});
  },[data,moderation,run]);
  const container=useRef<HTMLDivElement>(null);
  const login=useCallback(()=>setPanel("login"),[]);
  const user=viewer?.username;
  const panelContent = panel==="login" && !user ? <Account expanded/> :
    panel==="rank" && data ? <CommunityRanks game={data.game} user={user} uploaded={!!viewer?.avatar_url}/> :
    panel==="achievements" && data?.game.live && user ? <MyAchievements game={data.game} user={user}/> : null;
  return <div className="gh-player" ref={container}>
    <div className="gh-toolbar">
      <Link href={moderation?"/admin/games":"/games"}><ArrowLeft size={17}/> {moderation?"返回审核":"大厅"}</Link>
      <strong>{data?.game.title}</strong>
      {data && <small>V{data.game.version_number}</small>}
      {data && !data.game.live && <small>预览</small>}
      {data?.game.live && !moderation && <>
        <small className="gh-plays">{Math.max(plays,data.game.play_count).toLocaleString("zh-CN")} 次游玩</small>
        <GameLike key={user} game={data.game} user={user} login={login}/>
      </>}
      {data?.game.live && user && <button onClick={()=>setPanel("achievements")} aria-label="我的成就" title="我的成就"><Medal/></button>}
      {data?.game.live && <button onClick={()=>setPanel("rank")} aria-label="社区排行榜"><Trophy/></button>}
      {data?.game.live && !error && <button onClick={()=>setPanel("share")} aria-label="分享" title="分享" aria-haspopup="dialog"><Share2/></button>}
      {!user && <button onClick={login}>登录</button>}
      <button aria-label="重新加载游戏" disabled={isValidating} onClick={()=>{setRun(run+1);void mutate().catch(()=>{});}}><RotateCcw/></button>
      <button aria-label="全屏" onClick={()=>document.fullscreenElement?document.exitFullscreen():container.current?.requestFullscreen?.()}><Maximize/></button>
    </div>
    {error ? <p role="alert">{error.status===404?"作品未上线或已下架。":"暂时无法打开游戏，请点击重新加载游戏。"}</p> :
      data && !isValidating && (viewer || offline) ? <Frame key={data.game.version+":"+run+":"+(user ?? "")}
      game={data.game} url={data.url+"?hana-loader=1"} user={user} unavailable={!!offline} login={login} paused={!!panelContent || panel==="share"} onReady={onReady}/> :
      <div className="gh-stage" aria-busy><GameLoading/></div>}
    {panel==="share" && data?.game.live && <GameShare game={data.game} close={()=>setPanel(null)}/>}
    {panelContent &&
      <div className="gh-overlay"><section className="gh-sheet" role="dialog" aria-modal>
        <button className="gh-close" aria-label="关闭" onClick={()=>setPanel(null)}><X/></button>
        {panelContent}
      </section></div>}
  </div>;
}
