"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BookOpen, Pause, RotateCcw, Trophy, Volume2, VolumeX } from "lucide-react";
import { settleEncore, useRanking, useViewer, type Recording } from "@/services/api";
import { Encore, HEIGHT, STEP, WIDTH } from "./physics";
import { downloadCard, paint } from "./paint";
import { Chimes } from "./chimes";
import { Album, clock, Collection, GUEST, localNumber, Orb, Ranks, saveNumber, type Round } from "./panels";

type Props = { round: Round; owner: string; leave: () => void; restart: () => void; busy: boolean; notice: string };
type Status = "loading" | "playing" | "paused" | "end" | "error" | "restart";

export default function Stage({round,owner,leave,restart,busy,notice}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { mutate } = useViewer();
  const {data: ranks, mutate: refresh} = useRanking("score",owner);
  const [game] = useState(() => new Encore(round.sequence));
  const [sound] = useState(()=>new Chimes());
  const [muted,setMuted] = useState(false);
  const [status, setStatus] = useState<Status>("loading");
  const [panel,setPanel] = useState<"album"|"ranks"|null>(null);
  const [stats,setStats] = useState({ score:0, lights:0, next:game.next, chain:0, mask:round.album, drops:0 });
  const [atlas] = useState(() => {
    const image = new Image();
    image.src = "/games/encore/ornaments.webp";
    return image;
  });
  const [best] = useState(()=>localNumber(owner + ":best"));
  const [time,setTime] = useState(0);
  const [shaken,setShaken] = useState(false);
  const [signed,setSigned] = useState(false);
  const [cardError,setCardError] = useState(false);
  const [sync,setSync] = useState("");
  const [retry,setRetry] = useState(false);
  const pending = useRef<Recording | null>(null);
  const queue = useRef(Promise.resolve());
  const ended = useRef(false);
  const syncResult = useCallback((recording: Recording)=>{
    const user = round.player;
    if (!user) return;
    pending.current = recording;
    setSync("正在核对成绩…");
    setRetry(false);
    queue.current = queue.current.then(async()=>{
      try {
        const result = await settleEncore(user,recording);
        if (pending.current !== recording) return;
        pending.current = null;
        setSync(recording.checkpoint ? "返场用时已保存" : result.score ? "成绩已同步" : "本局未得分");
        void refresh().catch(()=>{});
      } catch (err) {
        if (pending.current !== recording) return;
        setSync(err instanceof Error ? err.message : "待同步");
        setRetry(true);
      }
    });
  },[round,refresh]);

  useEffect(()=>{
    const online = ()=>{ if (pending.current) syncResult(pending.current); };
    window.addEventListener("online",online);
    return ()=>window.removeEventListener("online",online);
  },[syncResult]);

  useEffect(() => {
    let disposed = false;
    canvas.current?.closest("section")?.scrollIntoView({block:"start"});
    atlas.decode().then(() => {
      if (!disposed) setStatus(document.hidden ? "paused" : "playing");
    }).catch(() => { if (!disposed) setStatus("error"); });
    return () => { disposed = true; sound.close(); };
  }, [atlas,sound]);

  useEffect(() => {
    if (owner === GUEST) return;
    const timer = window.setInterval(() => { void mutate().catch(() => {}); }, 15000);
    return () => window.clearInterval(timer);
  }, [mutate,owner]);

  const finish = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    setStatus("end");
    if (round.player && game.index) syncResult({id:round.id,ticks:game.ticks,moves:game.moves,checkpoint:false});
  },[game,round,syncResult]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (status !== "playing" || panel || !el || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.imageSmoothingQuality = "high";
    let id = 0, last = performance.now(), elapsed = 0, snapshot = "", shown = -1;
    let lights = game.lights;
    let pointer: number | undefined;
    const aim = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      game.move((e.clientX - box.left) * WIDTH / box.width);
    };
    function down(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0) return;
      pointer = e.pointerId;
      el!.setPointerCapture(pointer);
      aim(e);
      sound.unlock();
    }
    function move(e: PointerEvent) {
      if (e.pointerId === pointer || e.pointerType === "mouse") aim(e);
    }
    function up(e: PointerEvent) {
      if (e.pointerId !== pointer) return;
      pointer = undefined;
      aim(e);
      game.drop();
    }
    function cancel() { pointer = undefined; }
    function keyboard(e: KeyboardEvent) {
      if (e.target instanceof HTMLButtonElement && e.code === "Space") return;
      if (e.code === "ArrowLeft") game.move(game.aim - 12);
      else if (e.code === "ArrowRight") game.move(game.aim + 12);
      else if (e.code === "Space") {
        if (!e.repeat) { sound.unlock(); game.drop(); }
      } else if (e.code === "Escape") pause();
      else return;
      e.preventDefault();
    }
    function pause() { setStatus("paused"); }
    function hidden() { if (document.hidden) pause(); }
    const tick = (now: number) => {
      elapsed += Math.max(0,Math.min(0.1, (now - last) / 1000));
      last = now;
      while (elapsed >= STEP) {
        game.step();
        elapsed -= STEP;
      }
      paint(ctx, game, atlas, reduced);
      const current = game.index + "-" + game.score;
      if (current !== snapshot) {
        snapshot = current;
        const mask = [...game.seen].reduce((m,n)=>m | (1 << (n-1)),round.album);
        setStats({ score:game.score, lights:game.lights, next:game.next, chain:game.chain, mask, drops:game.index });
        if (!round.player) {
          saveNumber(owner + ":album",mask | localNumber(owner + ":album"));
          if (game.score > best) saveNumber(owner + ":best", Math.max(game.score,localNumber(owner + ":best")));
        }
        if (game.lights > lights) {
          lights = game.lights;
          sound.ring(lights);
          if (round.player && lights === 8) syncResult({id:round.id,moves:game.moves.slice(),ticks:game.ticks,checkpoint:true});
        }
      }
      const t = game.firstEncore || game.ticks;
      if (round.player && (t - shown >= 6 || game.finished || (game.firstEncore && shown!==t))) {
        shown = t;
        setTime(t);
      }
      if (game.finished) finish();
      else id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", keyboard);
    window.addEventListener("blur", pause);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      cancelAnimationFrame(id);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", keyboard);
      window.removeEventListener("blur", pause);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [game,status,atlas,best,round,panel,sound,syncResult,finish,owner]);

  function resume() { setStatus("playing"); canvas.current?.focus({preventScroll:true}); }
  function open(next:"album"|"ranks") {
    if (status==="playing") setStatus("paused");
    setPanel(next);
  }
  const playing = status==="playing";
  const waiting = sync === "正在核对成绩…";
  const tip = stats.lights === 8 ? "听见啦，那就再唱一首！" :
    stats.chain > 1 ? stats.chain + " 连锁！" : stats.lights === 1 ? "第一盏花灯亮啦！" :
    !stats.drops ? "拖动瞄准，松手或按空格投放" : "相同挂饰相碰合成，越线停留 3 秒后谢幕";
  return <div className="enc-stage">
    <div className="enc-head">
      <button aria-label={muted?"开启声音":"静音"} onClick={()=>{
        sound.setMuted(!muted);
        setMuted(!muted);
        if (!muted) sound.close(); else sound.unlock();
      }}>{muted?<VolumeX/>:<Volume2/>}</button>
      <h1>花咲浓的圣诞返场</h1>
      <button aria-label="暂停" onClick={()=>setStatus("paused")} disabled={!playing}><Pause/></button>
    </div>
    <div className="scorebar">
      <span>本局分数<strong data-testid="score">{stats.score}</strong></span>
      <span>{round.player?"返场用时":"本机最高"}<strong>{round.player?clock(time):Math.max(stats.score,best)}</strong></span>
      <span>下一只<Orb tier={stats.next}/></span>
      <i className={"enc-cloud"+(stats.chain>1?" cheering":"")}/>
    </div>
    <div className="board">
      <div className="lanterns" aria-label={"已点亮 " + stats.lights + " 盏花灯"}>
        {namesOfLights.map(i=><span key={i} className={stats.lights>i?"lit":""}>✿</span>)}
      </div>
      <canvas ref={canvas} tabIndex={0} width={WIDTH * 2} height={HEIGHT * 2}
        aria-label="圣诞返场舞台，左右方向键瞄准，空格投放" />
      {stats.lights===8 && <div className="enc-finale">✦　圣诞歌姬返场　✦</div>}
      {!playing && <div className="curtain">
        {status==="loading" && <p>正在点亮舞台…</p>}
        {status==="error" && <p role="alert">挂饰加载失败，请重新进入。</p>}
        {status==="paused" && <>
          <h2>中场休息</h2>
          <p>左右方向键瞄准，空格投放<br/>每局最多 15 分钟或 1024 投</p>
          <button className="enc-btn primary" onClick={resume}>继续游戏</button>
          <button className="enc-btn" onClick={finish}>结束本局</button>
        </>}
        {status==="restart" && <>
          <h2>重新开始？</h2><p>本局未结算的分数会丢失</p>
          <button className="enc-btn primary" disabled={busy} onClick={restart}>确认重开</button>
          <button disabled={busy} onClick={resume}>继续游戏</button>
        </>}
        {status==="end" && <>
          <h2>{stats.lights===8?"返场成功！":"演出谢幕"}</h2>
          <p>本局 {stats.score} 分 · 点亮 {stats.lights} 盏花灯<br/>
            最长 {game.longest} 连锁 {game.firstEncore ? " · " + clock(game.firstEncore) : ""}</p>
          <small role="status">{round.player ? sync : owner === GUEST ? "试玩成绩仅保存在本机，不计入排行榜" : "自由练习 · 成绩仅保存在本机"}</small>
          {round.player && ranks?.mine && <b>积分榜第 {ranks.mine.rank} 名 {ranks.mine.gap>0 && " · 距上一名 "+ranks.mine.gap+" 分"}</b>}
          {retry && <button className="enc-btn" onClick={()=>pending.current && syncResult(pending.current)}>重试同步</button>}
          {game.index > 0 && <div className="enc-card-controls">
            {round.nickname && <label><input type="checkbox" checked={signed} onChange={e=>setSigned(e.target.checked)}/>印昵称</label>}
            <button onClick={()=>downloadCard(game,atlas,signed?round.nickname:"").catch(()=>setCardError(true))}>
              {cardError?"重试保存":"保存圣诞贺卡"}</button>
          </div>}
          <button className="enc-btn primary" disabled={busy||waiting} onClick={restart}>再来一局</button>
        </>}
        {notice && <p role="alert">{notice}</p>}
        {status!=="loading" && <button disabled={busy||waiting} onClick={leave}>返回小游戏</button>}
      </div>}
    </div>
    <p className="game-tip" role="status">{round.player?"挑战":owner === GUEST?"试玩":"练习"} · {tip}</p>
    <div className="enc-tools">
      <button onClick={()=>open("ranks")}><Trophy/>排行</button>
      <button onClick={()=>open("album")}><BookOpen/>图鉴</button>
      <button disabled={!playing} onClick={()=>setStatus("restart")}><RotateCcw/>重开</button>
      {!round.player && <button disabled={!playing||!stats.drops||shaken} onClick={()=>{
        game.shake(); setShaken(true); sound.ring(3); canvas.current?.focus({preventScroll:true});
      }}><Bell/>{shaken?"已用":"摇铃"}</button>}
    </div>
    {panel && <div className="enc-overlay">
      {panel==="ranks" ? <Ranks close={()=>setPanel(null)}/> :
        owner === GUEST ? <Album mask={stats.mask} close={()=>setPanel(null)}/> :
        <Collection extra={stats.mask} close={()=>setPanel(null)}/>}
    </div>}
  </div>;
}

const namesOfLights = Array.from({length:8},(_,i)=>i);
