"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { Music2, Plus, UsersRound } from "lucide-react";
import { deleteSong, useCatalog, useViewer, type Song } from "@/services/api";
import { matches, pageSize, pageOf, Pagination, SongCover, SongSearch } from "@/components/song-tools";
import { Retry } from "@/components/account";

const Publisher = dynamic(() => import("./publisher"), { ssr: false });
const Users = dynamic(() => import("./users").then(module => module.Users), { ssr: false });

function SongManager({username}: {username: string}) {
  const {data,error,mutate} = useCatalog();
  const viewer = useViewer();
  const [query,setQuery] = useState("");
  const [requested,setPage] = useState(1);
  const [edit,setEdit] = useState<Song | "new" | null>(null);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const songs = (data?.songs ?? []).filter(song=>matches(song,query));
  const page = pageOf(songs.length,requested);

  async function remove(song: Song) {
    if(!window.confirm("确认删除《" + song.title + "》？这也会移除所有用户对该曲的收藏。")) return;
    setBusy(true);
    setMessage("");
    try {
      await deleteSong(username,song.id);
      setMessage("已删除《" + song.title + "》");
      await Promise.all([mutate(),viewer.mutate()]);
    } catch(err) {
      setMessage(err instanceof Error ? err.message : "删除失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  if (edit) return <Publisher username={username} song={edit==="new"?undefined:edit}
    close={()=>setEdit(null)} saved={()=>{
      setMessage(edit==="new" ? "发布成功" : "修改已保存");
      setEdit(null);
      setQuery("");
      setPage(1);
      void mutate().catch(()=>{});
    }}/>;

  return <>
    <div className="song-tools">
      <SongSearch value={query} change={value=>{setQuery(value);setPage(1);}}/>
      <button className="solid" disabled={busy} onClick={()=>{setEdit("new");setMessage("");}}>
        <Plus size={16}/>新增歌曲
      </button>
    </div>
    {message && <p role="status">{message}</p>}
    {error ? <Retry onRetry={()=>mutate()}/> : !data ? <p role="status">正在读取歌单…</p> :
    <>
      {!songs.length && <p className="empty">没有找到歌曲</p>}
      <ul>{songs.slice((page-1)*pageSize,page*pageSize).map(song=><li key={song.id}>
        <SongCover song={song}/>
        <div><strong>{song.title}</strong><small>{song.artist} · {song.language}{song.demo && " · 示例"}</small></div>
        <button disabled={busy} aria-label={"编辑 " + song.title} onClick={()=>{setEdit(song);setMessage("");}}>编辑</button>
        <button disabled={busy} className="danger" aria-label={"删除 " + song.title} onClick={()=>remove(song)}>删除</button>
      </li>)}</ul>
      <Pagination page={page} total={songs.length} change={setPage} />
    </>}
  </>;
}

export function Editor() {
  const { data, error } = useViewer();
  const [users,setUsers] = useState(false);
  if (error || !data?.admin || !data.username) return null;
  return <div className="manager" key={data.username}>
    <div className="manager-tabs">
      <button aria-pressed={!users} onClick={()=>setUsers(false)}><Music2 size={17}/>歌单管理</button>
      <button aria-pressed={users} onClick={()=>setUsers(true)}><UsersRound size={17}/>用户管理</button>
    </div>
    {users ? <Users username={data.username}/> : <SongManager username={data.username}/>}
  </div>;
}
