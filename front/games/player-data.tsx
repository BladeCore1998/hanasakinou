import { useEffect, useRef } from "react";
import { Medal } from "lucide-react";
import useSWR, {useSWRConfig} from "swr";
import { defaultAvatar } from "@/components/profile";
import { achievements, gameStats, playPulse, rankings, type PlayedGame } from "@/services/games";

export const achievementKey = (id:string,user:string)=>["achievements",id,user];
export const statsKey = (game:PlayedGame,user:string)=>["gameStats",game.id,game.version,user];

export function fallbackAvatar(user:string) {
  return avatarData(defaultAvatar(user));
}

async function avatarData(url:string) {
  // The sandbox can display data URLs but cannot fetch main-site assets.
  try {
    const response = await fetch(url,{credentials:"omit",signal:AbortSignal.timeout(5000)});
    if (!response.ok) return null;
    const image = await response.blob();
    if (image.type!=="image/webp") return null;
    return await new Promise<string|null>(resolve=>{
      const reader = new FileReader();
      reader.onload = ()=>resolve(String(reader.result));
      reader.onerror = ()=>resolve(null);
      reader.readAsDataURL(image);
    });
  } catch { return null; }
}

// Keep public image links and account settings outside the game sandbox.
export async function gameRankings(id:string,kind:string,avatars:boolean) {
  const {entries,mine}=await rankings(id,kind);
  const pictures=new Map<string,Promise<string|null>>();
  async function player({avatar,...item}:typeof entries[number]) {
    if (!avatars) return item;
    if (!avatar) return {...item,avatar:null};
    if (!pictures.has(avatar)) pictures.set(avatar,avatarData(avatar));
    return {...item,avatar:await pictures.get(avatar)};
  }
  const top=await Promise.all(entries.map(player));
  return {entries:top,mine:mine?await player(mine):null};
}

export function confirmProfile(dialog:HTMLDialogElement) {
  return new Promise<boolean>(resolve=>{
    dialog.showModal();
    const timer = setTimeout(()=>dialog.close("deny"),30_000);
    dialog.addEventListener("close",()=>{
      clearTimeout(timer);
      resolve(dialog.returnValue==="allow");
    },{once:true});
  });
}

// Only the host can start and stop a session. Never accept elapsed time from a game.
export function usePlayTime(game:PlayedGame,user:string|null|undefined,enabled:boolean) {
  const session = useRef<string|null>(null);
  const {mutate} = useSWRConfig();
  useEffect(()=>{
    if (!enabled || !user) return;
    const account = user;
    let timer:number;
    function start() {
      if (session.current || document.hidden) return;
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,"0")).join("");
      session.current = id;
      let started = false;
      function report() {
        void playPulse(game,account,id,started?"tick":"start").then(()=>{
          started = true;
        }).catch(()=>{}); // Retry on the next heartbeat, without blocking gameplay.
      }
      report();
      timer = window.setInterval(report,20_000);
    }
    function stop() {
      const id = session.current;
      if (!id) return;
      session.current = null;
      window.clearInterval(timer);
      void playPulse(game,account,id,"stop").then(()=>mutate(statsKey(game,account))).catch(()=>{});
    }
    function visibility() {
      if (document.hidden) stop();
      else start();
    }
    start();
    document.addEventListener("visibilitychange",visibility);
    window.addEventListener("pagehide",stop);
    window.addEventListener("pageshow",start);
    return ()=>{
      document.removeEventListener("visibilitychange",visibility);
      window.removeEventListener("pagehide",stop);
      window.removeEventListener("pageshow",start);
      stop();
    };
  },[game,user,enabled,mutate]);
  return session;
}

function duration(seconds:number) {
  const hours = Math.floor(seconds/3600);
  const minutes = Math.floor(seconds/60)%60;
  return (hours ? hours+" 小时 " : "")+(hours || minutes ? minutes+" 分 " : "")+seconds%60+" 秒";
}

export function MyAchievements({game,user}:{game:PlayedGame;user:string}) {
  const {data,error,mutate} = useSWR(achievementKey(game.id,user),()=>achievements(game.id,user),
    {dedupingInterval:0,shouldRetryOnError:false});
  const record = useSWR(statsKey(game,user),()=>gameStats(game,user),
    {dedupingInterval:0,shouldRetryOnError:false});
  const stats = record.data;
  return <>
    <h2>我的成就</h2>
    <div className="gh-record">
      {record.error ? <p role="alert">无法读取游戏数据，<button onClick={()=>void record.mutate()}>重试</button></p> :
        !stats ? "读取游戏数据中…" : <>
          <div>累计游玩 <b>{duration(stats.seconds)}</b></div>
          <div>云存档 <b>{stats.cloudUpdatedAt ? new Date(stats.cloudUpdatedAt).toLocaleString("zh-CN") : "暂无"}</b></div>
          {!!Object.keys(stats.stats).length && <details>
            <summary>游戏统计</summary>
            <dl>{Object.entries(stats.stats).map(([key,value])=>
              <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
          </details>}
        </>}
    </div>
    {error ? <p role="alert">无法读取成就，<button onClick={()=>void mutate()}>重试</button></p> :
      !data ? <p role="status">读取中…</p> :
      !data.entries.length && !data.inProgress.length ? <p>这款游戏中还没有解锁成就。</p> : <>
        <p className="gh-earned">已解锁 {data.entries.length} 项
          {data.inProgress.length>0 && " · 进行中 "+data.inProgress.length+" 项"} · 仅自己可见</p>
        <ul className="gh-achievements">{[...data.inProgress,...data.entries].map(entry=>
          <li key={entry.id}>
            <Medal/>
            <div>
              <strong>{entry.title}</strong>
              {entry.description && <p>{entry.description}</p>}
              {"progress" in entry ? <div className="gh-achievement-progress">
                <progress aria-label={entry.title} value={entry.progress} max={100}/>{entry.progress}%
              </div> : <time dateTime={new Date(entry.unlockedAt).toISOString()}>
                {new Date(entry.unlockedAt).toLocaleString("zh-CN")}
              </time>}
            </div>
          </li>
        )}</ul>
      </>}
  </>;
}
