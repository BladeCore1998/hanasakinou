"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type PointerEvent, type ReactNode } from "react";
import { useSWRConfig } from "swr";
import { ChartColumn, FileSpreadsheet, Gamepad2, GripVertical, Music2, Pin, Plus, UsersRound } from "lucide-react";
import { changeSong, deleteSong, moveSong, useManagedSongs, useViewer, type Song } from "@/services/api";
import { matches, pageSize, pageOf, Pagination, SongCover, SongSearch } from "@/components/song-tools";
import { Retry } from "@/components/account";

const Publisher = dynamic(() => import("./publisher"), { ssr: false });
const Transfer = dynamic(() => import("./transfer"), { ssr: false });
const Users = dynamic(() => import("./users").then(module => module.Users), { ssr: false });
const Analytics = dynamic(() => import("./analytics"), { ssr: false });

const filters = ["全部", "已发布", "草稿", "置顶"] as const;
type Filter = typeof filters[number];

function targetAt(event: PointerEvent<HTMLButtonElement>) {
  return document.elementFromPoint(event.clientX, event.clientY)
    ?.closest<HTMLElement>("[data-song-id]")?.dataset.songId;
}

function SongManager({username}: {username: string}) {
  const {data,error,mutate} = useManagedSongs(username);
  const {mutate: refresh} = useSWRConfig();
  const [query,setQuery] = useState("");
  const [filter,setFilter] = useState<Filter>("全部");
  const [requested,setPage] = useState(1);
  const [edit,setEdit] = useState<Song | "new" | "transfer" | null>(null);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const [drag, setDrag] = useState<{from: string; over?: string} | null>(null);
  const all = data?.songs ?? [];
  const groups = {
    全部: all, 已发布: all.filter(s=>s.published),
    草稿: all.filter(s=>!s.published), 置顶: all.filter(s=>s.pinned),
  };
  const songs = groups[filter].filter(song=>matches(song,query) || song.id.includes(query.trim()));
  const page = pageOf(songs.length,requested);
  const offset = (page-1)*pageSize;
  const dragging = songs.findIndex(song=>song.id===drag?.from);

  async function move(song: Song, target?: Song) {
    if (busy || !target || target.id === song.id) return;
    if (song.pinned !== target.pinned) {
      setMessage("置顶和普通歌曲分别排序，跨组移动请先更改置顶状态。");
      return;
    }
    setBusy(true);
    setMessage("正在保存排序…");
    try {
      await moveSong(username, song, target);
      await saved("排序已保存", false);
      setPage(Math.floor(songs.indexOf(target)/pageSize)+1);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "排序保存失败，请重试");
      await mutate();
    } finally {
      setBusy(false);
    }
  }

  async function saved(text: string, reset = true) {
    setMessage(text);
    setEdit(null);
    if (reset) {
      setQuery("");
      setFilter("全部");
      setPage(1);
    }
    await Promise.allSettled([mutate(), refresh("catalog"), refresh("me")]);
  }

  async function update(song: Song, action: "pin" | "publish" | "delete") {
    if (action === "delete" && !window.confirm("确认删除《" + song.title + "》？")) return;
    if (action === "publish" && song.published && !window.confirm("将《" + song.title + "》撤回草稿？前台将隐藏这首歌。")) return;
    setBusy(true);
    setMessage("");
    try {
      if (action === "delete") {
        await deleteSong(username,song.id);
        await saved("已删除《" + song.title + "》", false);
      } else {
        const pin = action === "pin";
        await changeSong(username,song.id,pin ? {pinned:!song.pinned} : {published:!song.published});
        const status = pin ? (song.pinned ? "已取消置顶" : "已置顶") : (song.published ? "已撤回草稿" : "已发布");
        await saved("《" + song.title + "》" + status, false);
      }
    } catch(err) {
      setMessage(err instanceof Error ? err.message : "操作失败，请刷新后重试");
    } finally {
      setBusy(false);
    }
  }

  if (edit === "transfer") return <Transfer username={username} close={()=>setEdit(null)} saved={saved}/>;
  if (edit) return <Publisher username={username} song={edit==="new"?undefined:edit}
    close={()=>setEdit(null)} saved={saved}/>;

  return <>
    <div className="song-tools library-tools">
      <SongSearch label="搜索歌名、歌手或编号" value={query} change={value=>{setQuery(value);setPage(1);}}/>
      <button className="subtle" disabled={busy} onClick={()=>setEdit("transfer")}>
        <FileSpreadsheet size={16}/>导入导出
      </button>
      <button className="solid" disabled={busy} onClick={()=>setEdit("new")}>
        <Plus size={16}/>新增歌曲
      </button>
    </div>
    <div className="manager-filters" role="group" aria-label="筛选歌曲">
      {filters.map(value=><button key={value} aria-pressed={filter===value}
        onClick={()=>{setFilter(value);setPage(1);}}>{value}<span>{groups[value].length}</span></button>)}
    </div>
    {message && <p role="status">{message}</p>}
    {error ? <Retry onRetry={()=>mutate()}/> : !data ? <p role="status">正在读取歌单…</p> :
    <>
      {!songs.length && <p className="empty">没有找到歌曲</p>}
      <ul>{songs.slice(offset,offset+pageSize).map((song,index)=><li className="managed-song" key={song.id}
        data-song-id={song.id} data-dragging={drag?.from===song.id}
        data-drop={drag?.over===song.id && drag.from!==song.id && songs[dragging]?.pinned===song.pinned
          ? (dragging < offset+index ? "after" : "before") : undefined}>
        <button type="button" className="song-grip" disabled={busy}
          aria-label={"调整排序 "+song.title} title="上下拖动或按 ↑ ↓ 调整排序"
          onPointerDown={event=>{
            if (!event.isPrimary || event.button!==0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setDrag({from:song.id});
          }}
          onPointerMove={event=>{
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const over = targetAt(event);
            if (over!==drag?.over) setDrag({from:song.id,over});
          }}
          onPointerUp={event=>{
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            setDrag(null);
            const id = targetAt(event);
            void move(song, songs.find(item=>item.id===id));
          }}
          onLostPointerCapture={()=>setDrag(null)}
          onKeyDown={event=>{
            if (event.key!=="ArrowUp" && event.key!=="ArrowDown") return;
            event.preventDefault();
            void move(song, songs[offset+index+(event.key==="ArrowUp" ? -1 : 1)]);
          }}>
          <GripVertical size={18}/>
        </button>
        <SongCover song={song}/>
        <div><strong>{song.title}</strong><small>{song.artist} · {song.language}{song.demo && " · 示例"}</small></div>
        <span className="song-state" data-live={song.published}>
          {song.published ? "已发布" : "草稿"}<small>排序 {song.position}</small>
        </span>
        <section className="row-actions" aria-label={song.title + " 操作"}>
          <button disabled={busy} aria-label={(song.pinned?"取消置顶 ":"置顶 ")+song.title} aria-pressed={song.pinned}
            onClick={()=>update(song,"pin")}><Pin size={14} fill={song.pinned?"currentColor":"none"}/>{song.pinned?"已置顶":"置顶"}</button>
          <button disabled={busy} aria-label={(song.published?"撤回草稿 ":"发布 ")+song.title}
            onClick={()=>update(song,"publish")}>{song.published?"撤回":"发布"}</button>
          <button disabled={busy} aria-label={"编辑 " + song.title} onClick={()=>setEdit(song)}>编辑</button>
          <button disabled={busy} className="danger" aria-label={"删除 " + song.title} onClick={()=>update(song,"delete")}>删除</button>
        </section>
      </li>)}</ul>
      <Pagination page={page} total={songs.length} change={setPage} />
    </>}
  </>;
}

export function Editor({ review }: { review?: ReactNode }) {
  const router = useRouter();
  const params = useSearchParams();
  const { data, error } = useViewer();
  const users = !review && params.get("tab") === "users";
  const analytics = !review && params.get("tab") === "analytics";
  if (error || !data?.admin || !data.username) return null;
  return <div className="manager" key={data.username}>
    <div className="manager-tabs">
      <button aria-pressed={!users && !review && !analytics} onClick={()=>router.push("/admin")}><Music2 size={17}/>歌单管理</button>
      <button aria-pressed={users} onClick={()=>router.push("/admin?tab=users")}><UsersRound size={17}/>用户管理</button>
      <button aria-pressed={!!review} onClick={()=>router.push("/admin/games")}><Gamepad2 size={17}/>游戏审核</button>
      <button aria-pressed={analytics} onClick={()=>router.push("/admin?tab=analytics")}><ChartColumn size={17}/>数据分析</button>
    </div>
    {review ?? (users ? <Users username={data.username}/> :
      analytics ? <Analytics username={data.username}/> : <SongManager username={data.username}/>)}
  </div>;
}
