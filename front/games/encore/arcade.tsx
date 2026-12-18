"use client";

import Stage from "./stage";
import { useRef, useState } from "react";
import { BookOpen, Gamepad2, Trophy } from "lucide-react";
import { startEncore, useRanking, useViewer, login } from "./sdk";
import { Collection, GUEST, localNumber, Orb, Ranks, type Round } from "./panels";


function practice(username: string): Round {
  const sequence = [1,1,...Array.from({length:1024},()=>[1,1,2,2,3][Math.floor(Math.random()*5)])];
  return { player:null, id:String(Date.now()), sequence, nickname:"", album:localNumber(username + ":album") };
}

export function Arcade() {
  const { data, error } = useViewer();
  // Keep a trial local even if a session is restored in another tab.
  const [trial, setTrial] = useState<Round | null>(null);
  const tryGame = () => setTrial(practice(GUEST));
  if (!data && !error) return <section className="encore"><p role="status">正在布置舞台…</p></section>;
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
  const nickname = useRef<HTMLInputElement>(null);
  function challenge() {
    if (nickname.current?.reportValidity()) void play(nickname.current.value);
  }
  const [panel, setPanel] = useState<"ranks"|"album"|null>(null);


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
  return <section className="encore">
    {round && username && (!round.player || username === round.player) ?
      <Stage round={round} key={round.id} owner={username} busy={busy} notice={notice}
        restart={()=>round.player ? play(round.nickname) : playPractice()}
        leave={()=>{ setRound(null); setNotice(""); close(); }}/> :
      panel === "ranks" ? <Ranks close={close}/> :
      panel === "album" ? <Collection close={close}/> :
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
          {username ? <div key={username}>
            <label>上榜昵称 <input ref={nickname} onKeyDown={e=>{if(e.key==="Enter" && !e.nativeEvent.isComposing) challenge();}}
              name="nickname" maxLength={12} pattern="[一-鿿a-zA-Z0-9_]{1,12}"
              title="1 至 12 位汉字、字母、数字或下划线" placeholder="留空自动取名" defaultValue={ranks?.nickname ?? ""}
              /></label>
            <small>挑战成绩自动上榜 · 对外仅展示昵称、徽章和成绩</small>
            <button className="enc-btn primary" disabled={busy} onClick={challenge}><Trophy size={19}/>{busy ? "正在开局…" : "开始游戏 · 挑战榜"}</button>
          </div> : <>
            <button className="enc-btn primary" onClick={tryGame}><Gamepad2 size={20}/>免登录试玩</button>
            <small>试玩成绩仅保存在本机，不计入排行榜</small>
            <button className="enc-btn" onClick={()=>void login()}><Trophy size={19}/>登录挑战</button>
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
