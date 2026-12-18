"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Maximize, RotateCcw } from "lucide-react";
import { localPreview } from "@/services/games";
import { Frame } from "./player";
import { prepare } from "./upload";

export async function preparePreview(user:string, files:File[]) {
  const parts = await prepare(files);
  const {origin,extensions} = await localPreview(user);
  if (origin === location.origin || !new URL(origin).hostname.startsWith("local-"))
    throw Error("请检查独立游戏域配置");
  for (const {path} of parts) {
    if (!extensions.includes(path.slice(path.lastIndexOf(".")+1).toLowerCase()) || !path.includes("."))
      throw Error("不支持的文件类型："+path);
  }
  return {origin,parts};
}

export type Preview = Awaited<ReturnType<typeof preparePreview>>;
const game = {id:"",version:"",title:"本地试玩",live:false,verified:false};
const unavailable = "无法启动本地试玩，请检查游戏域和浏览器的 Service Worker 设置，或上传草稿后预览。";

export function LocalPreview({preview,user,close}:{preview:Preview;user:string;close:()=>void}) {
  const {origin,parts} = preview;
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLDivElement>(null);
  const setup = useRef<HTMLIFrameElement>(null);
  const [ready,setReady] = useState(false);
  const [warning,setWarning] = useState("");
  const [run,setRun] = useState(0);
  useLayoutEffect(()=>{
    const modal = dialog.current!;
    modal.showModal();
    const timer = setTimeout(()=>setWarning(unavailable),60_000);
    function receive(event:MessageEvent) {
      if (event.origin!==origin) return;
      if (event.source===player.current?.querySelector("iframe")?.contentWindow &&
          typeof event.data?.gameError==="string") {
        setWarning("运行错误："+event.data.gameError.slice(0,240));
        return;
      }
      if (event.source!==setup.current?.contentWindow) return;
      if (event.data==="ready") {
        clearTimeout(timer);
        setWarning("");
        setReady(true);
      } else if (event.data==="unsupported") {
        clearTimeout(timer);
        setWarning(unavailable);
      } else if (typeof event.data?.missing==="string") {
        setWarning("找不到资源："+event.data.missing.slice(0,180));
      }
    }
    window.addEventListener("message",receive);
    return ()=>{
      clearTimeout(timer);
      window.removeEventListener("message",receive);
      modal.close();
    };
  },[origin]);
  return <dialog className="gh-local" ref={dialog} onCancel={close} aria-label="本地试玩">
    <iframe hidden title="本地资源" ref={setup} src={origin+"/play/setup.html"} referrerPolicy="origin"
      sandbox="allow-scripts allow-same-origin"
      onLoad={()=>setup.current?.contentWindow?.postMessage(parts,origin)}/>
    <div className="gh-player" ref={player}>
      <div className="gh-toolbar">
        <button type="button" onClick={close}><ArrowLeft/>返回投稿</button>
        <strong>本地试玩</strong>
        <button type="button" aria-label="重新加载游戏" disabled={!ready}
          onClick={()=>{setWarning("");setRun(run+1);}}><RotateCcw/></button>
        <button type="button" aria-label="全屏" onClick={()=>document.fullscreenElement?
          document.exitFullscreen():player.current?.requestFullscreen?.()}><Maximize/></button>
      </div>
      {warning && <p role="alert">{warning}</p>}
      {ready ? <Frame key={run} game={game} url={origin+"/play/local/index.html"} user={user}
        unavailable={false} login={()=>{}}/> : !warning && <p role="status">正在启动本地试玩…</p>}
    </div>
  </dialog>;
}
