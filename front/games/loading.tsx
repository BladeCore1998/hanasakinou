import { useLayoutEffect, useState, type RefObject } from "react";

type Progress = {
  state:"loading"|"ready"|"error";
  loaded:number;
  total:number;
};

const initial:Progress = {state:"loading",loaded:0,total:0};

export function useGameLoading(frame:RefObject<HTMLIFrameElement|null>) {
  const [progress,setProgress] = useState<Progress|null>(initial);
  useLayoutEffect(()=>{
    const element = frame.current;
    const target = element?.contentWindow;
    if (!element || !target) return;
    const fail = ()=>setProgress({...initial,state:"error"});
    let timer = setTimeout(fail,60_000);
    function cleanup() {
      clearTimeout(timer);
      element?.removeEventListener("load",finish);
      window.removeEventListener("message",receive);
    }
    // Older game servers only fire iframe.load. A reporting shell loads before the game.
    function finish() {
      clearTimeout(timer);
      timer = setTimeout(()=>{
        cleanup();
        setProgress(null);
      },220);
    }
    function receive(event:MessageEvent) {
      if (event.source!==target || event.origin!=="null" || event.data?.channel!=="hana:loading:1") return;
      const {state,loaded,total} = event.data;
      if (state==="error") {
        cleanup();
        fail();
        return;
      }
      if ((state!=="loading" && state!=="ready") || !Number.isSafeInteger(total) || total<=0 ||
          !Number.isSafeInteger(loaded) || loaded<0 || loaded>total) return;
      element?.removeEventListener("load",finish);
      clearTimeout(timer);
      setProgress({state,loaded,total});
      if (state==="ready") {
        window.removeEventListener("message",receive);
        finish();
      } else {
        timer = setTimeout(fail,60_000);
      }
    }
    element.addEventListener("load",finish,{once:true});
    window.addEventListener("message",receive);
    return cleanup;
  },[frame]);
  return progress;
}

function size(bytes:number) {
  if (bytes<1000) return bytes+" B";
  if (bytes<1_000_000) return (bytes/1000).toFixed(1)+" KB";
  return (bytes/1_000_000).toFixed(2)+" MB";
}

export function GameLoading({progress=initial}:{progress?:Progress}) {
  const {state,loaded,total} = progress;
  const ready = state==="ready";
  const percent = ready ? 100 : total ? Math.min(99,Math.floor(100*loaded/total)) : 0;
  const amount = ready && loaded<total ? "游戏大小 "+size(total) : size(loaded)+" / "+size(total);
  return <div className="gh-loading">
    <div className="gh-loading-body">
      <div className="gh-loading-art" aria-hidden="true"/>
      {state==="error" ? <div role="alert">游戏加载失败，请在上方重新加载。</div> : <>
        <div className="gh-loading-title" role="status">
          {ready?"加载完成":total?"正在加载游戏":"正在准备游戏"}
        </div>
        <div className="gh-loading-track" role="progressbar" aria-label="游戏加载进度"
          aria-valuenow={total?percent:undefined} aria-valuetext={total?percent+"%，"+amount:undefined}>
          <div style={{width:percent+"%"}}/>
        </div>
        <div className="gh-loading-info">
          {total>0 && <>
            <span>{amount}</span>
            <strong>{percent}%</strong>
          </>}
        </div>
      </>}
    </div>
  </div>;
}
