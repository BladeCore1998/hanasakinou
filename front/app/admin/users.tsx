"use client";

import { useState } from "react";
import { moderateProfile, setDisabled, setRole, useUsers, type ManagedUser } from "@/services/api";
import { Pagination, SongSearch } from "@/components/song-tools";
import { Retry } from "@/components/account";
import { Avatar } from "@/components/profile";

type Operation = () => Promise<unknown>;

function MemberRow({ user, username, busy, run }: {
  user: ManagedUser; username: string; busy: boolean;
  run: (operation: Operation, message: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user.nickname);
  const [reset, setReset] = useState(false);
  const identity = user.email ?? user.username;
  const role = user.admin ? "设为普通用户" : "设为管理员";
  const status = user.disabled ? "恢复账号" : "停用账号";

  function changeRole() {
    if (window.confirm("确认将「" + identity + "」" + role + "？该用户需重新登录。")) {
      void run(() => setRole(username, user.id, !user.admin), "角色已更新，该用户需重新登录。");
    }
  }

  function changeStatus() {
    const notice = user.disabled ? "恢复后可重新登录。" : "所有设备将立即退出，停用期间无法登录。";
    if (window.confirm("确认" + (user.disabled ? "恢复" : "停用") + "「" + identity + "」？" + notice)) {
      void run(() => setDisabled(username, user.id, !user.disabled),
        user.disabled ? "账号已恢复，可重新登录。" : "账号已停用，所有登录会话已注销。");
    }
  }

  return <li className="member-row">
    <Avatar username={user.username} src={editing && reset ? null : user.avatar_url}/>
    <div className="member-identity">
      <strong>{user.nickname}</strong>
      <small>{identity}</small>
    </div>
    <span className="role-label">{user.admin ? "管理员" : "普通用户"}</span>
    <span className="member-state" data-disabled={user.disabled}>{user.disabled ? "已停用" : "正常"}</span>
    {user.username === username ? <small className="self-label">当前账号</small> :
      <section className="row-actions" aria-label={identity + " 的管理操作"}>
        <button disabled={busy} aria-expanded={editing} onClick={() => {
          setName(user.nickname); setReset(false); setEditing(!editing);
        }}>{editing ? "收起" : "编辑资料"}</button>
        <button disabled={busy} onClick={changeRole}>{role}</button>
        <button disabled={busy} className={user.disabled ? "" : "danger"} onClick={changeStatus}>{status}</button>
      </section>}
    {editing && <form className="member-edit" onSubmit={async event => {
      event.preventDefault();
      if (!name.trim() || busy) return;
      if (reset && !window.confirm("确认移除「" + identity + "」的自定义头像？")) return;
      if (await run(() => moderateProfile(username, user.id, name.trim(), reset), "用户资料已更新。")) {
        setEditing(false);
      }
    }}>
      <label>昵称<input type="text" required maxLength={20} value={name} disabled={busy}
        onChange={event => setName(event.target.value)} /></label>
      {user.avatar_url && <label><input type="checkbox" checked={reset} disabled={busy}
        onChange={event => setReset(event.target.checked)}/>重置头像</label>}
      <button type="button" disabled={busy} onClick={() => setEditing(false)}>取消</button>
      <button className="solid" type="submit"
        disabled={busy || !name.trim() || (!reset && name.trim() === user.nickname)}>保存修改</button>
    </form>}
  </li>;
}

export function Users({ username }: { username: string }) {
  const [page, setPage] = useState(1);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const {data, error, mutate} = useUsers(username, page, query);

  async function run(operation: Operation, success: string) {
    setMessage("");
    setBusy(true);
    try {
      await operation();
      setMessage(success);
      const next = await mutate();
      if (next && !next.users.length && page > 1) setPage(page - 1);
      return true;
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "修改失败");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return <>
    <form className="song-tools" onSubmit={event => {
      event.preventDefault(); setPage(1); setQuery(input.trim()); setMessage("");
    }}>
      <SongSearch label="搜索邮箱、昵称或账号" value={input} change={value => {
        setInput(value);
        if (!value) { setQuery(""); setPage(1); setMessage(""); }
      }}/>
      <button type="submit" className="solid">查询</button>
    </form>
    {message && <p role="status">{message}</p>}
    {error ? <Retry onRetry={() => mutate()}/> : !data ? <p role="status">正在读取用户…</p> :
      <>
        {data.users.length === 0 && <p className="empty">没有匹配的用户</p>}
        <ul>{data.users.map(user => <MemberRow key={user.id} user={user} username={username}
          busy={busy} run={run}/>)}</ul>
        <Pagination total={data.total} size={10} unit="人" page={page} change={setPage}/>
      </>}
  </>;
}
