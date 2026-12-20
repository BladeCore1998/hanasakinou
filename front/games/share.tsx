import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Download, Link2, Share2, X } from "lucide-react";
import type { Game } from "@/services/games";
import styles from "./share.module.css";

export const defaultCover="/wisteria/game-cover.webp";

function qqLink(game:Game,url:string) {
  const query=new URLSearchParams({
    url,title:game.title,summary:Array.from(game.description.trim()).slice(0,120).join(""),
    pics:new URL(game.cover_url || defaultCover,url).href,site:"花咲浓小游戏",
  });
  return "https://connect.qq.com/widget/shareqq/index.html?"+query;
}

type Poster={src:string;blob:Blob};

// 仅在用户点分享后挂载。海报与复制、转发始终使用同一个作品地址。
export function GameShare({game,close}:{game:Game;close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [poster,setPoster]=useState<Poster|null>();
  const [notice,setNotice]=useState("");
  const [manual,setManual]=useState(false);
  const [large,setLarge]=useState(false);
  const url=new URL("/games?game="+encodeURIComponent(game.id),location.origin).href;
  const local=["localhost","127.0.0.1","[::1]"].includes(location.hostname);
  const filename=game.title.replace(/[\\/:*?"<>|]/g,"_")+"-花咲浓小游戏.png";
  const canShare=typeof navigator.share==="function";

  useLayoutEffect(()=>{
    const modal=dialog.current!;
    modal.showModal();
    return ()=>modal.close();
  },[]);

  useEffect(()=>{
    let disposed=false;
    let src:string|undefined;
    void import("./poster").then(async({makePoster})=>{
      if (disposed) return;
      const blob=await makePoster(game,url,defaultCover,local);
      if (disposed) return;
      src=URL.createObjectURL(blob);
      setPoster({src,blob});
    }).catch(()=>{if (!disposed) setPoster(null);});
    return ()=>{
      disposed=true;
      if (src) URL.revokeObjectURL(src);
    };
  },[game,url,local]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setManual(false);
      setNotice("已复制作品链接");
    } catch {
      setManual(true);
      setNotice("请长按或选中下方链接复制。");
    }
  }

  async function share(wechat:boolean) {
    setManual(false);
    const fallback=wechat
      ? "请保存海报，在微信聊天或朋友圈发送图片。也可以复制链接发给好友。"
      : "请复制链接或保存海报后转发。";
    if (!canShare) {
      setNotice(fallback);
      return;
    }
    try {
      // 预先生成图片，保留这次点击的用户激活状态。平台不支持文件时改发链接。
      let payload:ShareData={title:game.title,url};
      if (wechat && poster && typeof File!=="undefined") {
        const file=new File([poster.blob],filename,{type:"image/png"});
        if (navigator.canShare?.({files:[file]})) payload={files:[file]};
      }
      setNotice(wechat?"请在系统分享中选择微信。若没有微信，可保存海报后发送。":"");
      await navigator.share(payload);
    } catch (error) {
      setNotice(error instanceof Error && error.name==="AbortError"?"":fallback);
    }
  }

  return <dialog className={styles.dialog} ref={dialog} aria-label="分享游戏"
    data-large={large} onCancel={e=>{e.preventDefault();if (large) setLarge(false);else close();}}
    onClick={e=>{if (e.target===e.currentTarget) close();}}>
    <div className={styles.content}>
      <div className={styles.head}>
        <h2>分享游戏</h2><span title={game.title}>{game.title}</span>
        <button type="button" aria-label="关闭分享" onClick={close}><X size={20}/></button>
      </div>
      {poster ? <button type="button" className={styles.poster} aria-label={large?"缩小海报":"放大海报"}
        onClick={()=>setLarge(!large)}>
        <Image src={poster.src} width={1080} height={1350} unoptimized loading="eager"
          alt={game.title+"分享海报，含游戏封面、简介和作品二维码"}/>
      </button> : <div className={styles.loading} role="status">
        {poster===null?"海报生成失败，仍可分享链接。":"正在生成海报…"}
      </div>}
      {large ? <button type="button" className={styles.back} onClick={()=>setLarge(false)}>返回分享</button> :
        <div className={styles.actions}>
          <button type="button" onClick={copy}><span><Link2/></span>复制链接</button>
          <a className={styles.save} aria-disabled={!poster} download={filename} href={poster?.src}
            onClick={()=>{setManual(false);setNotice("若未自动下载，请长按或右键保存海报。");}}>
            <span><Download/></span>保存海报
          </a>
          <button type="button" className={styles.wechat} onClick={()=>share(true)}>
            <span><svg aria-hidden="true" viewBox="0 0 32 32" fill="currentColor">
              <path d="M13.4 4C7 4 2 8.2 2 13.3c0 2.9 1.6 5.4 4 7.1l-1.1 3.8 4.1-2.1a13 13 0 0 0 4.1.7 8.8 8.8 0 0 1-1.1-4.1c0-5.1 4.7-9 10.3-9l1.9.2C22.5 6.4 18.3 4 13.4 4"/>
              <path d="M22 11.2c5 0 9 3.4 9 7.5 0 2.4-1.2 4.3-3.4 5.9l1 3.1-3.2-1.7c-1.1.3-2.2.5-3.4.5-4.9 0-9-3.5-9-7.8s4.1-7.5 9-7.5"/>
              <g fill="#10ae64"><circle cx="9.6" cy="10.5" r="1.4"/><circle cx="17.4" cy="10.5" r="1.4"/>
                <circle cx="19" cy="16.7" r="1.15"/><circle cx="25" cy="16.7" r="1.15"/></g>
            </svg></span>微信
          </button>
          <a href={qqLink(game,url)} target="_blank" rel="noopener noreferrer" className={styles.qq}
            onClick={()=>{setManual(false);setNotice("若 QQ 页面无法打开，可以复制链接或保存海报后发给好友。");}}>
            <span><svg aria-hidden="true" viewBox="0 0 32 32" fill="currentColor">
              <path d="M16 1.5c-5.4 0-9 4.5-9.1 10.5-1.3 1.5-1.2 2.2-1.1 3.1-2 2.7-3.8 8.4-2.2 9.3 1 .5 2.4-1.3 3.2-2.6.6 1.8 1.8 3.5 3.1 4.5-2 .6-3.4 1.6-3.1 2.6.4 1.8 6.5 1.6 9.2.4 2.7 1.2 8.8 1.4 9.2-.4.3-1-1.1-2-3.1-2.6 1.3-1 2.5-2.7 3.1-4.5.8 1.3 2.2 3.1 3.2 2.6 1.6-.9-.2-6.6-2.2-9.3.1-.9.2-1.6-1.1-3.1C25 6 21.4 1.5 16 1.5"/>
            </svg></span>QQ
          </a>
          {canShare && <button type="button" onClick={()=>share(false)} title="通过系统分享链接">
            <span><Share2/></span>更多
          </button>}
        </div>}
      <div className={styles.hint} role="status">
        {large?"长按或右键保存海报":notice || (poster?"点击放大，长按或右键保存海报":"")}
        {local && <div>本机测试地址仅在当前设备有效。</div>}
      </div>
      {manual && !large && <input aria-label="作品固定链接" readOnly value={url}
        ref={input=>{input?.select();}} onClick={e=>e.currentTarget.select()}/>}
    </div>
  </dialog>;
}
