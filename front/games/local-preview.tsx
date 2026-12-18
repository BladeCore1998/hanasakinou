"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Maximize, RotateCcw } from "lucide-react";
import { localPreview } from "@/services/games";
import { Frame } from "./player";
import { prepare } from "./upload";

export async function preparePreview(user:string, files:File[]) {
  const parts = await prepare(files);
  const {base,extensions} = await localPreview(user);
  const {origin,pathname} = new URL(base);
  if (origin === location.origin || !/^\/play\/local\/[0-9a-f]{32}$/.test(pathname))
    throw Error("请检查独立游戏域配置");
  for (const {path} of parts) {
    if (!extensions.includes(path.slice(path.lastIndexOf(".")+1).toLowerCase()) || !path.includes("."))
      throw Error("不支持的文件类型："+path);
  }
  return {base,parts};
}

export type Preview = Awaited<ReturnType<typeof preparePreview>>;
const game = {id:"",version:"",title:"本地试玩",live:false,verified:false};
const unavailable = "无法启动本地试玩，请检查游戏域设置，或上传草稿后预览。";

export function LocalPreview({preview,user,close}:{preview:Preview;user:string;close:()=>void}) {
  const {base,parts} = preview;
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLDivElement>(null);
  const [warning,setWarning] = useState("");
  const [run,setRun] = useState(0);
  useLayoutEffect(()=>{
    const modal = dialog.current!;
    modal.showModal();
    return ()=>modal.close();
  },[]);
  useLayoutEffect(()=>{
    const timer = setTimeout(()=>setWarning(unavailable),60_000);
    let sent = false;
    function receive(event:MessageEvent) {
      const frame = player.current?.querySelector("iframe")?.contentWindow;
      if (!frame || event.source!==frame || event.origin!=="null") return;
      if (!sent && event.data===base && event.ports[0]) {
        sent = true;
        clearTimeout(timer);
        event.ports[0].postMessage(parts);
        event.ports[0].close();
      } else if (typeof event.data?.gameError==="string") {
        setWarning("运行错误："+event.data.gameError.slice(0,240));
      } else if (typeof event.data?.missing==="string") {
        setWarning("找不到资源："+event.data.missing.slice(0,180));
      }
    }
    window.addEventListener("message",receive);
    return ()=>{
      clearTimeout(timer);
      window.removeEventListener("message",receive);
    };
  },[base,parts,run]);
  return <dialog className="gh-local" ref={dialog} onCancel={close} aria-label="本地试玩">
    <div className="gh-player" ref={player}>
      <div className="gh-toolbar">
        <button type="button" onClick={close}><ArrowLeft/>返回投稿</button>
        <strong>本地试玩</strong>
        <button type="button" aria-label="重新加载游戏"
          onClick={()=>{setWarning("");setRun(run+1);}}><RotateCcw/></button>
        <button type="button" aria-label="全屏" onClick={()=>document.fullscreenElement?
          document.exitFullscreen():player.current?.requestFullscreen?.()}><Maximize/></button>
      </div>
      {warning && <p role="alert">{warning}</p>}
      <Frame key={run} game={game} url={base+"/index.html"} user={user}
        unavailable={false} login={()=>{}}/>
    </div>
  </dialog>;
}
