"use client";

import { useState } from "react";
import { Crown, Timer, Trophy, X } from "lucide-react";
import { Retry } from "@/components/account";
import { useRanking, useViewer } from "@/services/api";

export const names = ["困困浓","围巾浓","铃铛浓","雪兔浓","麋鹿浓","礼盒浓","唱诗浓","星夜浓","圣诞歌姬"];
export type Round = { id: string; player: string | null; sequence: number[]; nickname: string; album: number };
// Login names cannot contain a colon. Never reuse an account's storage for trials.
export const GUEST = "local:guest";

export function clock(ticks: number) {
  const hundredths = Math.round(ticks * 100 / 120);
  const two = (n: number) => String(n).padStart(2,"0");
  return two(Math.floor(hundredths / 6000)) + ":" + two(Math.floor(hundredths / 100) % 60) + "." + two(hundredths % 100);
}

export function Orb({ tier, dim = false }: { tier: number; dim?: boolean }) {
  return <i className={"ornament tier-" + tier + (dim ? " dim" : "")} role="img"
    aria-label={dim ? "未解锁" : names[tier-1]} />;
}

export function Album({ mask, close }: { mask: number; close: () => void }) {
  const [tier, setTier] = useState(0);
  return <div className="enc-panel">
    <button className="enc-close" aria-label="关闭图鉴" onClick={close}><X /></button>
    <h2>浓浓图鉴</h2>
    {tier ? <div className="enc-zoom"><Orb tier={tier}/><h3>{names[tier-1]}</h3>
      <button className="enc-btn" onClick={()=>setTier(0)}>全部造型</button></div> :
      <><p>相同挂饰相碰就能合成下一阶</p>
        <div className="enc-grid">{names.map((name,i) => {
          const unlocked = !!(mask & (1 << i));
          return <button key={name} disabled={!unlocked} onClick={()=>setTier(i+1)}>
            <Orb tier={i+1} dim={!unlocked}/>{i+1} · {unlocked ? name : "未解锁"}
          </button>;
        })}</div>
        <small>点亮八盏花灯，邀请歌姬返场</small></>}
  </div>;
}

export function Ranks({ close }: { close: () => void }) {
  const [kind,setKind] = useState<"score"|"speed">("score");
  const {data: viewer} = useViewer();
  const {data, error, mutate} = useRanking(kind, viewer?.username);
  const format = (v: number) => kind === "score" ? v.toLocaleString("zh-CN") : clock(v);
  const mine = data?.mine;
  return <div className="enc-panel">
    <button className="enc-close" aria-label="关闭排行榜" onClick={close}><X /></button>
    <h2>圣诞排行榜</h2>
    <div className="rank-tabs">
      <button aria-pressed={kind === "score"} onClick={()=>setKind("score")}><Trophy size={17}/>星光积分榜</button>
      <button aria-pressed={kind === "speed"} onClick={()=>setKind("speed")}><Timer size={17}/>最快返场榜</button>
    </div>
    <small>{kind === "score" ? "单局最高分" : "首次合出九阶的最快用时"} · 前 50 名</small>
    {error ? <Retry onRetry={()=>mutate()}/> : !data ? <p>读取中…</p> : <>
      {!data.entries.length ? <p className="rank-empty">还没有纪录，等你来点亮！</p> :
        <div className="rank-scroll">
          <div className="podium">{data.entries.slice(0,3).map(e=>
            <div key={e.rank} className={"place" + e.rank}>
              <Crown size={22} fill="currentColor"/><Orb tier={e.tier}/>
              <b>第 {e.rank} 名</b><span>{e.name}</span><strong>{format(e.value)}</strong>
            </div>)}</div>
          {data.entries.slice(3).map(e=><div className="rank-row" key={e.rank}>
            <b>{e.rank}</b><Orb tier={e.tier}/><span>{e.name}</span><strong>{format(e.value)}</strong>
          </div>)}
        </div>}
      <div className="my-rank">{mine ? <>
        <b>我的排名　#{mine.rank}　{format(mine.value)}</b>
        {mine.rank > 1 && <small>{mine.gap ? "距上一名还差 " + format(mine.gap) + (kind === "score" ? " 分" : "") : "与上一名成绩相同"}</small>}
      </> : viewer?.username ? "你还没有这项成绩" : "登录后参加挑战，成绩自动上榜"}</div>
    </>}
  </div>;
}

export function localNumber(key: string) {
  try { return Number(localStorage.getItem("hana:encore:" + key)) || 0; } catch { return 0; }
}
export function saveNumber(key: string, n: number) {
  try { localStorage.setItem("hana:encore:" + key, String(n)); } catch { /* 存储不可用时仍可游戏 */ }
}

export function Collection({ close, extra = 0 }: { close: () => void; extra?: number }) {
  const {data} = useViewer();
  const {data: ranks} = useRanking("score", data?.username);
  const [local] = useState(()=>localNumber((data?.username ?? GUEST) + ":album"));
  return <Album close={close} mask={local | (ranks?.album ?? 0) | extra}/>;
}
