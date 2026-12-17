"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { BookOpen, Gamepad2, Trophy, X } from "lucide-react";
import { Account } from "@/components/account";
import { startEncore, useRanking, useViewer } from "@/services/api";
import { Collection, GUEST, localNumber, Orb, Ranks, type Round } from "./panels";

const Stage = dynamic(() => import("./stage"), { ssr: false, loading: () => <p role="status">正在布置舞台…</p> });

function practice(username: string): Round {
  const sequence = [1,1,...Array.from({length:1024},()=>[1,1,2,2,3][Math.floor(Math.random()*5)])];
  return { player:null, id:String(Date.now()), sequence, nickname:"", album:localNumber(username + ":album") };
}

export function Arcade() {
  const { data } = useViewer();
  // Keep a trial local even if a session is restored in another tab.
  const [trial, setTrial] = useState<Round | null>(null);
  const tryGame = () => setTrial(practice(GUEST));
  if (trial) return <section className="encore">
    <Stage key={trial.id} round={trial} owner={GUEST} restart={tryGame}
      leave={()=>setTrial(null)} busy={false} notice="" />
  </section>;
  return <Lobby key={data?.username ?? ""} username={data?.username} tryGame={tryGame} />;
}

function Lobby({username,tryGame}:{username?: string | null; tryGame: () => void}) {
  const {mutate,error} = useViewer();
  const {data: ranks} = useRanking("score", username);
  const [round, setRound] = useState<Round | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<"login"|"ranks"|"album"|null>(null);


  async function play(name?: string) {
    if (!username || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await startEncore(username, name || undefined);
      setRound({ player: username, ...result });
      setPanel(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "无法开局，请稍后重试");
      void mutate().catch(()=>{});
    } finally {
      setBusy(false);
    }
  }

  async function playPractice() {
    if (!username || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const current = await mutate();
      if (current?.username === username) setRound(practice(username));
    } catch {
      setNotice("无法确认登录状态，请稍后再试");
    } finally {
      setBusy(false);
    }
  }

  const close = () => setPanel(null);
  const showLogin = panel === "login" && !username;
  return <section className="encore">
    {round && username && (!round.player || username === round.player) ?
      <Stage round={round} key={round.id} owner={username} busy={busy} notice={notice}
        restart={()=>round.player ? play(round.nickname) : playPractice()}
        leave={()=>{ setRound(null); setNotice(""); close(); }}/> :
      panel === "ranks" ? <Ranks close={close}/> :
      panel === "album" ? <Collection close={close}/> :
      showLogin ? <div className="enc-panel">
        <button className="enc-close" aria-label="返回大厅" onClick={close}><X/></button>
        <h2>登录挑战</h2><Account expanded/>
      </div> :
      <div className="enc-home">
        <div className="enc-logo">
          <p>✦　CHRISTMAS ENCORE　✦</p>
          <h1>花咲浓的圣诞返场</h1>
        </div>
        <div className="enc-art" aria-hidden="true">
          <Orb tier={9}/><Orb tier={2}/><Orb tier={4}/><i className="enc-cloud"/>
        </div>
        <div className="enc-panel">
          <p>拖一拖，松手落下。两只一样的浓浓碰在一起就会长大！</p>
          {username ? <form key={username} onSubmit={e=>{
            e.preventDefault();
            void play(String(new FormData(e.currentTarget).get("nickname")));
          }}>
            <label>上榜昵称 <input name="nickname" maxLength={12} pattern="[一-鿿a-zA-Z0-9_]{1,12}"
              title="1 至 12 位汉字、字母、数字或下划线" placeholder="留空自动取名" defaultValue={ranks?.nickname ?? ""}
              /></label>
            <small>挑战成绩自动上榜 · 对外仅展示昵称、徽章和成绩</small>
            <button className="enc-btn primary" disabled={busy}><Trophy size={19}/>{busy ? "正在开局…" : "开始游戏 · 挑战榜"}</button>
          </form> : <>
            <button className="enc-btn primary" onClick={tryGame}><Gamepad2 size={20}/>免登录试玩</button>
            <small>试玩成绩仅保存在本机，不计入排行榜</small>
            <button className="enc-btn" onClick={()=>setPanel("login")}><Trophy size={19}/>登录挑战</button>
          </>}
          {username && <button className="enc-btn" disabled={busy} onClick={playPractice}>
            <Gamepad2 size={20}/>自由练习</button>}
          {error && <p role="alert">账号服务暂不可用，仍可免登录试玩</p>}
          {notice && <p role="alert">{notice}</p>}
          <div className="enc-tools">
            <button onClick={()=>setPanel("ranks")}><Trophy size={17}/>排行榜</button>
            <button onClick={()=>setPanel("album")}><BookOpen size={17}/>图鉴</button>
          </div>
        </div>
      </div>}
  </section>;
}
