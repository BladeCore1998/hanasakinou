"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import useSWR from "swr";
import { z } from "zod";
import { ArrowLeft, Maximize, RotateCcw, Trophy, X } from "lucide-react";
import { Account } from "@/components/account";
import { useViewer } from "@/services/api";
import { loadGame, rankings, submitScore, type Game } from "@/services/games";

const score = z.object({
  value:z.number().int().positive(), kind:z.enum(["score","speed"]), nickname:z.string().max(12).optional()
});
export function Frame({game,url,user,unavailable,login}:{
  game:Pick<Game,"title"|"live"|"id"|"version">;url:string;user?:string|null;unavailable:boolean;login:()=>void
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const previewSave = useRef<string|null>(null);
  const [ready,setReady] = useState(false);
  const origin = new URL(url).origin;
  useLayoutEffect(()=>{
    if (origin === window.location.origin) return;
    let active = true;
    let lastWrite = 0;
    let count = 0;
    let windowStart = Date.now();
    async function invoke(method:string,payload:Record<string,unknown>) {
      if (method==="session") return {loggedIn:!!user, unavailable};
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
        return rankings(game.id,payload.kind==="speed"?"speed":"score");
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
      if (++count>40) return;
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
  },[game,origin,user,login,unavailable]);
  return <div className="gh-stage" aria-busy={!ready}>
    {!ready && <span role="status">正在加载游戏…</span>}
    <iframe ref={frame} title={game.title} src={url} referrerPolicy="origin"
      onLoad={()=>requestAnimationFrame(()=>requestAnimationFrame(()=>setReady(true)))}
      sandbox="allow-scripts"/>
  </div>;
}

function CommunityRanks({game}:{game:Game}) {
  const [kind,setKind] = useState("score");
  const {data,error} = useSWR(["board",game.id,kind],()=>rankings(game.id,kind),{dedupingInterval:0});
  return <>
    <h2>社区排行榜</h2>
    <p>由游戏自行报分，未经官方验分。</p>
    <div className="gh-actions">{["score","speed"].map(k=>
      <button key={k} aria-pressed={k===kind} onClick={()=>setKind(k)}>{k==="score"?"最高分":"最短用时 · 毫秒"}</button>)}</div>
    {error ? "榜单暂不可用" : !data ? "读取中…" : <>
      {data.mine && <p>我的最佳　{data.mine.value}</p>}
      {!data.entries.length && <p>还没有成绩</p>}
      <ol>{data.entries.map(e=><li key={e.rank}><b>{e.name}</b>　{e.value}</li>)}</ol>
    </>}
  </>;
}

export function Player({version,mode,moderation=false}:{version:string;mode:"game"|"play"|"preview";moderation?:boolean}) {
  const {data:viewer,error:offline} = useViewer();
  const {data,error,isValidating,mutate} = useSWR(viewer || offline ? ["launch",mode,version,viewer?.username] : null,()=>loadGame(version,mode),
    {shouldRetryOnError:false,revalidateOnFocus:false,revalidateOnReconnect:false,dedupingInterval:0});
  const [panel,setPanel] = useState<"login"|"rank"|null>(null);
  const [run,setRun] = useState(0);
  const container=useRef<HTMLDivElement>(null);
  const login=()=>setPanel("login");
  const user=viewer?.username;
  return <div className="gh-player" ref={container}>
    <div className="gh-toolbar">
      <Link href={moderation?"/admin/games":"/games"}><ArrowLeft size={17}/> {moderation?"返回审核":"大厅"}</Link>
      <strong>{data?.game.title}</strong>
      {data && <small>V{data.game.version_number}</small>}
      {data && !data.game.live && <small>预览</small>}
      {data?.game.live && <button onClick={()=>setPanel("rank")} aria-label="社区排行榜"><Trophy/></button>}
      {!user && <button onClick={login}>登录</button>}
      <button aria-label="重新加载游戏" disabled={isValidating} onClick={()=>{setRun(run+1);void mutate().catch(()=>{});}}><RotateCcw/></button>
      <button aria-label="全屏" onClick={()=>document.fullscreenElement?document.exitFullscreen():container.current?.requestFullscreen?.()}><Maximize/></button>
    </div>
    {error ? <p role="alert">{error.status===404?"作品未上线或已下架。":"暂时无法打开游戏，请点击重新加载游戏。"}</p> :
      data && !isValidating && (viewer || offline) ? <Frame key={version+":"+run+":"+user} {...data}
      user={user} unavailable={!!offline} login={login}/> : <p>正在加载游戏…</p>}
    {((panel==="login" && !user) || (panel==="rank" && data)) &&
      <div className="gh-overlay"><section className="gh-sheet" role="dialog" aria-modal>
        <button className="gh-close" aria-label="关闭" onClick={()=>setPanel(null)}><X/></button>
        {panel==="login"?<Account expanded/>:data && <CommunityRanks game={data.game}/>}
      </section></div>}
  </div>;
}
