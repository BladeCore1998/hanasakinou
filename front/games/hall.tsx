"use client";

import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ComponentType, type ReactElement } from "react";
import useSWR, { useSWRConfig } from "swr";
import { ArrowRight, ArrowUpRight, BookOpen, Clock3, Flame, Gamepad2, Upload, FolderOpen, ImagePlus, UserRound, X, Play, Link2 } from "lucide-react";
import { useViewer } from "@/services/api";
import { Pagination } from "@/components/song-tools";
import { listGames, decide, editDetails, removeVersion, type Game, type GameSort, type GameView, type VersionSummary } from "@/services/games";
import { Player } from "./player";
import { GameLike } from "./like";
import { upload } from "./upload";
import { LocalPreview, preparePreview, type Preview } from "./local-preview";

const labels = {draft:"草稿",pending:"待审核",approved:"已通过",rejected:"已退回",uploading:"上传中"};
const defaultCover = "/wisteria/game-cover.webp";

type Editor = {mode:"upload";previous?:Game} | {mode:"details"|"resume";previous:Game};

function Submit({user,editor,cancel,done}:{user:string;editor:Editor;cancel:()=>void;done:(notice:string)=>void}) {
  const {previous,mode}=editor;
  const editing=mode==="details";
  const [task,setTask]=useState<Game|undefined>(mode==="resume"?previous:undefined);
  const [transfer,setTransfer]=useState<AbortController>();
  const [finishing,setFinishing]=useState(false);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort("leave"),[]);
  const resubmit=editing && previous.state!=="draft";
  const [title,setTitle]=useState(previous?.title??"");
  const [description,setDescription]=useState(previous?.description??"");
  const [cover,setCover]=useState<string|null>();
  const picture=cover===undefined?previous?.cover_url:cover;
  const changed=title.trim()!==previous?.title || description.trim()!==previous?.description || cover!==undefined;
  const form=useRef<HTMLFormElement>(null);
  const picker=useRef<HTMLInputElement>(null);
  useEffect(()=>{form.current?.scrollIntoView({block:"start"});},[]);
  const [files,setFiles]=useState<File[]>([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [preview,setPreview]=useState<Preview>();
  function chooseCover(image?:File) {
    if (!image) return;
    if (!["image/jpeg","image/png","image/webp"].includes(image.type) || image.size>5*1024*1024) {
      setMessage("请选择不超过 5 MB 的 JPG、PNG 或 WebP 图片。");
      return;
    }
    setMessage("");
    setBusy(true);
    const reader=new FileReader();
    reader.onload=()=>setCover(String(reader.result));
    reader.onerror=()=>setMessage("封面读取失败，请重新选择。");
    reader.onloadend=()=>setBusy(false);
    reader.readAsDataURL(image);
  }
  function select(input:HTMLInputElement) {
    setMessage("");
    setFiles(Array.from(input.files??[]));
    input.value="";
  }
  async function play() {
    setBusy(true);
    setMessage("正在本地检查文件…");
    try {
      setPreview(await preparePreview(user,files));
      setMessage("");
    } catch(err) { setMessage(err instanceof Error?err.message:"无法启动本地试玩"); }
    finally { setBusy(false); }
  }
  const folder=useRef<HTMLInputElement>(null);
  const file=useRef<HTMLInputElement>(null);
  return <form className="gh-form" ref={form} onSubmit={async e=>{
    e.preventDefault();
    if (busy || preview || !title.trim() || (editing && !changed)) return;
    const data={title:title.trim(),description:description.trim(),cover:cover?cover.split(",")[1]:cover};
    setBusy(true);
    setMessage("");
    try {
      if (editing) {
        await editDetails(user,previous.version,data);
        done(resubmit?"修改已提交审核，通过后将更新上架。":"草稿已更新。");
      } else {
        const controller=new AbortController();
        setTransfer(controller);
        active.current=controller;
        let draft=task;
        try {
          await upload({user,details:data,files,previous,resume:task,signal:controller.signal,progress:setMessage,
            started:item=>{draft=item;setTask(item);},finishing:()=>setFinishing(true)});
          done("草稿已保存，试玩确认后即可提交审核。");
        } catch(err) {
          if (controller.signal.reason==="cancel") {
            if (draft) await removeVersion(user,draft);
            done("已取消上传。");
          } else if (controller.signal.reason==="pause") {
            setMessage("上传已暂停，可继续上传。");
          } else if (!controller.signal.aborted) {
            const detail=err instanceof Error && err.name==="Error"?err.message:"上传中断，请检查网络。";
            setMessage(detail+(draft?" 可选择原文件继续上传。":""));
          }
        } finally {
          active.current=null;
          setTransfer(undefined);
          setFinishing(false);
        }
      }
    } catch(err) { setMessage(err instanceof Error?err.message:"保存失败"); }
    finally {setBusy(false);}
  }}>
    <button type="button" aria-label={editing?"取消编辑":"取消投稿"} className="gh-close" onClick={cancel} disabled={busy}><X/></button>
    <h2>{editing?"编辑游戏资料":task?"继续上传":previous?"上传新版本":"投稿小游戏"}</h2>
    {task && <small>《{task.title}》 · 请用原文件续传，已传部分将自动跳过。上传任务保留至 {new Date((task.created+86400)*1000).toLocaleString("zh-CN")}。</small>}
    {resubmit && <small>沿用此版本的游戏文件。审核通过后，新资料才会在大厅显示。</small>}
    {!task && <><div className="gh-art">
      <div className="gh-thumbnail">
        <Image src={picture || defaultCover} alt={picture?"封面预览":"默认封面预览"} width={288} height={162} unoptimized/>
      </div>
      <div>
        <input hidden type="file" aria-label="游戏封面" accept="image/jpeg,image/png,image/webp" ref={picker}
          onChange={e=>{chooseCover(e.target.files?.[0]);e.target.value="";}}/>
        <div className="gh-actions">
          <button type="button" disabled={busy} onClick={()=>picker.current?.click()}><ImagePlus/>{picture?"更换封面":"上传封面"}</button>
          {picture && <button type="button" disabled={busy} onClick={()=>{setCover(previous?.cover_url?null:undefined);setMessage("");}}>移除</button>}
        </div>
        <small>未上传时使用默认封面。建议 16:9 横图，支持 JPG、PNG 或 WebP，限 5 MB。</small>
      </div>
    </div>
    <label>游戏名称<input name="title" required maxLength={60} disabled={busy} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label>简介和玩法<textarea name="description" maxLength={500} rows={3} disabled={busy} value={description} onChange={e=>setDescription(e.target.value)}/></label></>}
    {!editing && <>
    <div className="gh-actions">
      <input hidden ref={file} type="file" aria-label="HTML 或 ZIP" accept=".html,.zip" onChange={e=>select(e.target)}/>
      <input hidden ref={folder} type="file" aria-label="游戏目录" {...{webkitdirectory:""}} onChange={e=>select(e.target)}/>
      <button type="button" disabled={busy} onClick={()=>file.current?.click()}><Upload/>选择 HTML 或 ZIP</button>
      <button type="button" disabled={busy} onClick={()=>folder.current?.click()}><FolderOpen/>选择目录</button>
      <button type="button" disabled={busy||!files.length} onClick={play}><Play/>本地试玩</button>
    </div>
    <small>{files.length===1?files[0].name:files.length?"已选择 "+files.length+" 个文件":"单 HTML 可直接上传。ZIP 或目录的根目录需要 index.html。"}</small>
    <small>单文件 ≤ 50 MB，展开后合计 ≤ 100 MB，最多 200 个文件。请将依赖一并打包。</small>
    <small>本地试玩不会上传文件、读取玩家资料或写入账号数据。</small>
    <Link className="gh-guide" href="/games/guide" target="_blank" rel="noopener noreferrer">
      <BookOpen/>查看开发指南与示例<ArrowUpRight/>
    </Link>
    {preview && <LocalPreview preview={preview} user={user} close={()=>setPreview(undefined)}/>}
    <details><summary>接入 HanaGame SDK（可选）</summary>
      <p>在入口页引入平台提供的脚本。发布后，登录玩家可以同步存档、统计和成就。请在游戏开始时读取云存档，结算时保存。</p>
      <pre>{`<script src="./hana-sdk.js"></script>
<script>
  async function start() {
    const { loggedIn, live } = await HanaGame.session();
    if (loggedIn && live) return HanaGame.loadCloud();
    return HanaGame.loadProgress();
  }
  async function finish(points) {
    const { loggedIn, live } = await HanaGame.session();
    if (!loggedIn || !live) return HanaGame.saveProgress({ points });
    await HanaGame.saveCloud({ points });
    const { value } = await HanaGame.addStat("rounds");
    await HanaGame.setAchievementProgress(
      "ten_rounds", Math.min(100, value * 10), "完成十局"
    );
    await HanaGame.submitScore(points);
    return HanaGame.rankings();
  }
</script>`}</pre>
      <p>用 HanaGame.achievements()、stats() 和 playTime() 查询成就、统计和累计游玩秒数。调用 getProfile() 时，玩家可选择是否提供昵称和头像。</p>
      <p>请处理网络异常。云存档冲突时先读取最新进度，重复累加统计会多记一次。</p>
    </details>
    {!task && <label><input type="checkbox" required/> 我确认拥有作品及素材的发布权限</label>}
    </>}
    {message && <p role="status">{message}</p>}
    {finishing ? null : transfer ? <div className="gh-actions">
      <button type="button" onClick={()=>transfer.abort("pause")}>暂停上传</button>
      <button type="button" onClick={()=>{if(window.confirm("取消上传并清除已传文件？")) transfer.abort("cancel");}}>取消上传</button>
    </div> : <button className="gh-primary" disabled={busy||!title.trim()||(editing?!changed:!files.length)}>
      {resubmit?"保存并提交审核":editing?"保存草稿":task?"继续上传":"上传并保存草稿"}
    </button>}
    {task && !transfer && <button type="button" disabled={busy} onClick={async()=>{
      if (!window.confirm("取消上传并清除已传文件？")) return;
      setBusy(true);
      try {
        await removeVersion(user,task);
        done("已取消上传。");
      } catch(err) {
        setMessage(err instanceof Error?err.message:"取消失败，请刷新后重试");
      } finally {setBusy(false);}
    }}>取消上传</button>}
  </form>;
}

function Share({id}:{id:string}) {
  const [copied,setCopied]=useState(false);
  return <button type="button" onClick={async()=>{
    const url=new URL("/games?game="+id,location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(()=>setCopied(false),2000);
    } catch {window.prompt("请复制作品链接",url);}
  }}><Link2/>{copied?"已复制":"复制链接"}</button>;
}

function Card({item,view,user,moderation,update,act,busy}:{
  item:Game;view:GameView;user?:string;moderation:boolean;update:(mode:Editor["mode"])=>void;
  act:(action:string,target?:VersionSummary)=>void;busy:boolean;
}) {
  const path=moderation?"/admin/games":"/games";
  const uploading=item.state==="uploading";
  const cover=uploading?null:item.cover_url;
  const requested=item.live && item.hide_request!=null;
  const expired=uploading && item.expired;
  const status=requested?"下架申请中":item.live?"已上线":view==="manage"?"已下架":expired?"上传已过期":labels[item.state];
  return <article className="gh-card">
    <div className="gh-cover"><span>社区作品 · V{item.version_number}</span>
      <Image src={cover || defaultCover} className={cover?undefined:"gh-default-cover"}
        alt={item.title+"封面"} width={640} height={360} unoptimized/>
    </div>
    <div className="gh-body">
      {view!=="all" && <small>{status}　{new Date(item.created*1000).toLocaleString("zh-CN")}</small>}
      <h2>{item.title}</h2>
      {item.author_nickname && <small className="gh-author"><UserRound size={14}/>投稿人 · {item.author_nickname}</small>}
      <p>{item.description||"点击开始，体验这款小游戏。"}</p>
      {item.reason && <p>退回原因　{item.reason}</p>}
      {requested && <small className="gh-request">申请下架 · {item.hide_request || "未填写原因"}</small>}
      {uploading && !expired && <small>可续传至 {new Date((item.created+86400)*1000).toLocaleString("zh-CN")}</small>}
      {item.live && (view==="all" || view==="mine") && <div className="gh-activity">
        <span><Gamepad2 size={18} aria-hidden/>{item.play_count.toLocaleString("zh-CN")} 次游玩</span>
        <GameLike game={item} user={user}/>
      </div>}
      <div className="gh-actions">
        {!uploading && <Link className={moderation?"solid":"gh-primary"} href={path+(item.live?"?game="+item.id:"?preview="+item.version)}><Play size={16} fill="currentColor"/>{item.live?"开始游戏":"预览"}<ArrowRight/></Link>}
        {item.live && <Share id={item.id}/>}
        {view==="review" && <>
          <button disabled={busy} onClick={()=>act("publish")}>通过并发布</button>
          <button disabled={busy} onClick={()=>act("reject")}>退回</button>
        </>}
        {view==="manage" && <>
          {item.live ? <button disabled={busy} onClick={()=>act(requested?"approve_hide":"hide")}>{requested?"同意下架":"下架"}</button> :
            <button disabled={busy} onClick={()=>act("publish")}>重新上线</button>}
          {requested && <button disabled={busy} onClick={()=>act("deny_hide")}>拒绝下架</button>}
        </>}
        {view==="mine" && (uploading ? <>
          {!expired && <button className="gh-primary" disabled={busy} onClick={()=>update("resume")}>继续上传</button>}
          <button disabled={busy} onClick={()=>act("cancel")}>取消上传</button>
        </> : <>
          {item.state==="draft" && <button disabled={busy} onClick={()=>act("submit")}>提交审核</button>}
          {item.state==="pending" ?
            <button disabled={busy} onClick={()=>act("withdraw")}>撤回审核</button> :
            <button disabled={busy} onClick={()=>update("details")}>编辑资料</button>}
          {item.live && <button disabled={busy} onClick={()=>act(requested?"cancel_hide":"request_hide")}>{requested?"撤销下架申请":"申请下架"}</button>}
          <button disabled={busy} onClick={()=>update("upload")}>上传新版</button>
          {!item.live && <button className="gh-delete" disabled={busy} onClick={()=>act("delete")}>
            {item.state==="draft"?"删除草稿":"删除投稿"}
          </button>}
        </>)}
      </div>
      {view==="manage" && !!item.history?.length && <details className="gh-history">
        <summary>历史版本（{item.history.length}）</summary>
        {requested && <small>请先处理下架申请，再切换版本。</small>}
        {item.history.map(previous=><div className="gh-history-row" key={previous.version}>
          <strong>V{previous.version_number} · {previous.title}</strong>
          <small>{new Date(previous.created*1000).toLocaleString("zh-CN")}</small>
          <div className="gh-actions">
            <Link href={path+"?preview="+previous.version}>预览 V{previous.version_number}</Link>
            <button disabled={busy || requested} onClick={()=>act("publish",previous)}>
              {item.live?"切换到":"上线"} V{previous.version_number}
            </button>
          </div>
        </div>)}
      </details>}
    </div>
  </article>;
}

export function Hall({reviewPanel: ReviewPanel}:{reviewPanel?:ComponentType<{review:ReactElement}>}) {
  const moderation=!!ReviewPanel;
  const params=useSearchParams();
  const mode=params.has("game")?"game":params.has("preview")?"preview":"play";
  const version=params.get(mode);
  const {data:viewer,error:viewerError}=useViewer();
  const user=viewer?.username ?? undefined;
  const [tab,setTab]=useState<GameView>(moderation || params.has("review")?"review":"all");
  const [page,setPage]=useState(1);
  const [sort,setSort]=useState<GameSort>("latest");
  const hall=useRef<HTMLElement>(null);
  const [editing,setEditing]=useState<Editor>();
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const view=!user || ((tab==="review" || tab==="manage") && !viewer?.admin)?"all":tab;
  const {mutate:invalidate}=useSWRConfig();
  const refresh=()=>invalidate(key=>Array.isArray(key) && key[0]==="games",undefined,{revalidate:true});
  const restricted=moderation && (viewerError || !viewer?.admin || !user);
  // 切换分类后刷新可能返回与缓存相同的列表，也要订阅请求结束状态。
  const {data,error,mutate,isValidating}=useSWR(version || restricted?null:["games",view,user,page,sort],()=>listGames(view,page,user,sort),
    {dedupingInterval:0});
  if (version && !restricted) {
    const player=<Player key={mode+version} version={version} mode={mode} moderation={moderation}/>;
    return moderation ? <main>{player}</main> : player;
  }
  async function act(item:Game,action:string,target?:VersionSummary) {
    if (!user || busy) return;
    const prompts:Record<string,string>={
      reject:"退回原因",request_hide:"申请下架《"+item.title+"》？审核期间仍可游玩，可填写原因",deny_hide:"拒绝下架的原因"
    };
    const confirm:Record<string,string>={
      hide:"下架",approve_hide:"同意下架",cancel:"取消上传并清除已传文件",withdraw:"撤回审核并恢复草稿",cancel_hide:"撤销下架申请"
    };
    const messages:Record<string,string>={
      submit:"已提交审核",withdraw:"已撤回审核，作品已恢复为草稿",delete:item.state==="draft"?"草稿已删除":"投稿已删除",cancel:"已取消上传",
      publish:target?"已上线 V"+target.version_number:"已发布",reject:"投稿已退回",
      request_hide:"已提交下架申请",cancel_hide:"已撤销下架申请",deny_hide:"已拒绝下架申请"
    };
    const reason=prompts[action]?window.prompt(prompts[action]+"（最多 200 字）"):"";
    if (target && !window.confirm("确认上线《"+target.title+"》V"+target.version_number+"？"+
      (item.live?"当前上线的 V"+item.version_number+" 将被替换。":""))) return;
    if (action==="delete" && !window.confirm("确认永久删除《"+item.title+"》V"+item.version_number+"？删除后无法恢复。若这是最后一个版本，点赞、游玩次数、排行榜和所有玩家在本作的云存档、统计、游玩时长和成就也会清空。")) return;
    if (reason===null || (confirm[action] && !window.confirm("确认"+confirm[action]+"《"+item.title+"》？"))) return;
    if (reason.length>200) {setNotice("原因不能超过 200 字");return;}
    setBusy(true);
    try {
      if (action==="delete" || action==="cancel") await removeVersion(user,item);
      else await decide(user,target?.version ?? item.version,action,reason);
      setEditing(undefined);
      setNotice(messages[action]??"版本状态已更新");
      await refresh();
    } catch(e) {setNotice(e instanceof Error?e.message:"操作失败");}
    finally {setBusy(false);}
  }
  function switchTo(key:GameView) {setTab(key);setPage(1);setEditing(undefined);setNotice("");}
  const list=<section className={moderation?"game-review":"gh"} ref={hall} aria-busy={isValidating}>
    {!moderation && <div className="gh-head"><div><small>HANA ARCADE</small><h1>小游戏大厅</h1></div>
      <div className="gh-actions">
        <Link href="/games/guide" prefetch={false} target={editing?"_blank":undefined} rel="noopener"><BookOpen/>开发指南</Link>
        {user?<button className="gh-primary" onClick={()=>{setNotice("");setEditing({mode:"upload"});}}><Upload/>投稿游戏</button>:
          <Link className="gh-primary" href="/account">登录后投稿 <ArrowRight/></Link>}
      </div>
    </div>}
    <nav className={moderation?"manager-filters":"gh-actions"} aria-label="游戏分类">
      {!moderation && <>
        <button aria-pressed={view==="all"} onClick={()=>switchTo("all")}>全部游戏</button>
        {user && <button aria-pressed={view==="mine"} onClick={()=>switchTo("mine")}>我的投稿</button>}
      </>}
      {viewer?.admin && <>
        <button aria-pressed={view==="review"} onClick={()=>switchTo("review")}>投稿审核</button>
        <button aria-pressed={view==="manage"} onClick={()=>switchTo("manage")}>上架管理</button>
      </>}
      {!moderation && !editing && view==="all" && <div className="gh-sort" role="group" aria-label="游戏排序">
        <button aria-pressed={sort==="latest"} onClick={()=>{setSort("latest");setPage(1);}}>
          <Clock3 aria-hidden/>最新
        </button>
        <button aria-pressed={sort==="popular"} title="按游玩次数排序，次数相同按点赞数排序"
          onClick={()=>{setSort("popular");setPage(1);}}>
          <Flame aria-hidden/>最热门
        </button>
      </div>}
    </nav>
    {view==="manage" && <p className={moderation?"hint":undefined}>每款游戏只显示一次。下架后显示最近创建的已通过版本，展开历史版本可预览或切换。</p>}
    {!editing && view==="mine" && <p>每款游戏除当前上架版外，只保留最近创建的 3 个历史版本。已通过和已退回的版本合并计算，超出的旧版本会自动删除。</p>}
    {!editing && view==="mine" && <p>已上线的版本需先申请下架，下架后即可删除。</p>}
    {editing && user && <Submit key={user+editing.mode+editing.previous?.version} user={user} editor={editing}
      cancel={()=>{setEditing(undefined);void refresh();}} done={message=>{void refresh();switchTo("mine");setNotice(message);}}/>}
    {notice && <p role="status">{notice}</p>}
    {editing ? null : error ? <p role="alert">暂时无法加载游戏 <button onClick={()=>void mutate()}>重试</button></p> :
      !data ? <p>加载中…</p> : !data.total ? <p className={moderation?"empty":undefined}>{{
        review:"暂无待审核的投稿",manage:"暂无已通过的投稿",mine:"还没有投稿，上传你的第一款游戏吧。",all:"暂无已发布的游戏"
      }[view]}</p> : <>
        <div className="gh-grid">{data.items.map(item=><Card key={item.version} item={item} view={view} user={user} moderation={moderation} busy={busy}
          update={mode=>{setNotice("");setEditing({mode,previous:item});}} act={(a,target)=>void act(item,a,target)}/>)}</div>
        <Pagination page={data.page} total={data.total} size={data.size} unit={view==="all" || view==="manage"?"款":"个"} change={next=>{
          setPage(next);
          setNotice("");
          hall.current?.scrollIntoView({block:"start"});
        }}/>
      </>}
  </section>;
  return ReviewPanel ? <ReviewPanel review={list}/> : list;
}
