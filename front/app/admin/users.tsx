"use client";

import { useState } from "react";
import { setRole, useUsers } from "@/services/api";
import { Pagination, SongSearch } from "@/components/song-tools";
import { Retry } from "@/components/account";

export function Users({ username }: { username: string }) {
  const [page, setPage] = useState(1);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const {data, error, mutate} = useUsers(username,page,query);
  async function change(id: number, name: string, admin: boolean) {
    if (!window.confirm("确认将「" + name + "」设为" + (admin ? "管理员" : "普通用户") + "？该用户需重新登录。")) return;
    setMessage("");
    setBusy(true);
    try {
      await setRole(username,id,admin);
      setMessage("角色已更新，该用户需重新登录。");
      await mutate();
    } catch(err) {
      setMessage(err instanceof Error ? err.message : "修改失败");
    } finally {
      setBusy(false);
    }
  }
  return <>
    <form className="song-tools" onSubmit={event=>{event.preventDefault(); setPage(1); setQuery(input.trim());}}>
      <SongSearch label="搜索账号或邮箱" value={input} change={value=>{
        setInput(value);
        if(!value){setQuery("");setPage(1);}
      }} />
      <button type="submit" className="solid">查询</button>
    </form>
    {message && <p role="status">{message}</p>}
    {error ? <Retry onRetry={()=>mutate()}/> : !data ? <p role="status">正在读取用户…</p> :
      <>
        {data.users.length === 0 && <p className="empty">没有匹配的用户</p>}
        <ul>{data.users.map(user=><li key={user.id}>
          <div><strong>{user.email ?? user.username}</strong>{user.email && <small>{user.username}</small>}</div>
          <span className="role-label">{user.admin ? "管理员" : "普通用户"}</span>
          {user.username === username ? <small>当前账号</small> :
            <button disabled={busy} onClick={()=>change(user.id,user.email ?? user.username,!user.admin)}>
              {user.admin ? "设为普通用户" : "设为管理员"}
            </button>}
        </li>)}</ul>
        <Pagination total={data.total} size={10} unit="人" page={page} change={setPage} />
      </>}
  </>;
}
