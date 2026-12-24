"use client";

import Link from "next/link";
import { ChevronDown, LockKeyhole } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { bindEmail, changePassword, register, resetPassword, sendCode, signIn, signOut, useViewer } from "@/services/api";
import { Avatar, Profile } from "./profile";

type Mode = "login" | "register" | "reset" | "bind";
const titles = { login: "登录", register: "注册", reset: "重置密码", bind: "确认绑定" };
const newPasswordLimits = { minLength: 8, maxLength: 64 };
// 已有账号可能使用旧规则允许的长密码。
const loginLimits = { minLength: 8, maxLength: 128 };

function AuthForm({ admin = false, bindUsername }: { admin?: boolean; bindUsername?: string }) {
  const { mutate } = useViewer();
  const [mode, setMode] = useState<Mode>(bindUsername ? "bind" : "login");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [fallbackUsername, setFallbackUsername] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState(0);
  const login = mode === "login";
  const newPassword = mode === "register" || mode === "reset";

  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => setRemaining(remaining - 1), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);

  function clearVerification() {
    setCode("");
    setFallbackUsername(undefined);
    setNotice("");
    setError("");
    setRemaining(0);
  }

  function change(next: Mode) {
    setMode(next);
    clearVerification();
  }

  async function requestCode() {
    if (busy || mode === "login") return;
    setBusy(true);
    clearVerification();
    try {
      const delivery = await sendCode(email.trim(), mode, bindUsername);
      setRemaining(60);
      if (!delivery.sent) {
        setCode(delivery.code);
        setFallbackUsername(delivery.username);
        return;
      }
      setNotice(delivery.preview ? "当前为本地预览，请在 backend/.local-preview/latest.txt 查看验证码，不会发到真实邮箱。" : "验证码已发送，请在 10 分钟内填写。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "发送失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = new FormData(event.currentTarget);
    const password = String(input.get("password"));
    const address = email.trim();
    setError("");
    setNotice("");
    if (newPassword && password !== input.get("confirm")) {
      setError("两次输入的密码不一致");
      return;
    }
    setBusy(true);
    try {
      if (mode === "reset") {
        await resetPassword(address, code, password);
        change("login");
        setNotice("密码已更新，请使用新密码登录。");
      } else if (bindUsername) {
        const user = await bindEmail(bindUsername, address, code, password);
        await mutate(user, { revalidate: false });
      } else {
        const user = login ? await signIn(address, password) : await register(address, code, password, fallbackUsername);
        await mutate(user, { revalidate: false });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      {mode === "reset" ? (
        <h2>找回密码</h2>
      ) : !admin && !bindUsername && (
        <div className="auth-tabs">
          {(["login", "register"] as const).map(tab =>
            <button key={tab} type="button" aria-pressed={mode === tab} disabled={busy}
              onClick={() => change(tab)}>{tab === "login" ? "账号登录" : "邮箱注册"}</button>
          )}
        </div>
      )}
      <label htmlFor="identity">{login ? (admin ? "管理员账号" : "邮箱或账号") : "邮箱"}</label>
      <input id="identity" type={login ? "text" : "email"} required maxLength={254}
        autoComplete={login ? "username" : "email"} placeholder={login ? "邮箱或已有账号" : "请输入邮箱地址"}
        disabled={busy} value={email} onChange={e => {
          const next = e.target.value;
          if (!login && next.trim().toLowerCase() !== email.trim().toLowerCase()) clearVerification();
          setEmail(next);
        }} />
      {!login && <>
        <label htmlFor="code">{fallbackUsername ? "临时注册码" : "邮箱验证码"}</label>
        <div className="code-line">
          <input id="code" name="code" required inputMode="numeric" autoComplete={fallbackUsername ? "off" : "one-time-code"}
            readOnly={!!fallbackUsername}
            value={code} onChange={e => setCode(e.target.value)} disabled={busy}
            maxLength={4} pattern="[0-9]{4}" placeholder="4 位数字" />
          <button type="button" disabled={busy || remaining > 0 || !email.trim()}
            onClick={event => {
              const field = event.currentTarget.form?.elements.namedItem("identity") as HTMLInputElement;
              if (field.reportValidity()) void requestCode();
            }}>
            {remaining ? remaining + " 秒后重发" : "获取验证码"}
          </button>
        </div>
        {fallbackUsername && <div className="registration-fallback" role="status">
          <p>邮件暂时无法发送，已自动填入临时注册码。请在 10 分钟内注册。</p>
          <label htmlFor="fallback-username">请保存登录账号</label>
          <input id="fallback-username" readOnly autoComplete="username" value={fallbackUsername}
            onFocus={event => event.currentTarget.select()}/>
          <p>邮箱尚未绑定。请用上方账号和密码登录，稍后可在「我的账号」绑定邮箱。</p>
        </div>}
      </>}
      <label htmlFor="password">{mode === "reset" ? "新密码" : bindUsername ? "当前密码" : "密码"}</label>
      <input key={mode} id="password" name="password" type="password" required
        {...(newPassword ? newPasswordLimits : loginLimits)}
        autoComplete={newPassword ? "new-password" : "current-password"} placeholder={newPassword ? "8 至 64 个字符" : "请输入密码"} />
      {newPassword && <>
        <label htmlFor="confirm">确认密码</label>
        <input id="confirm" type="password" name="confirm" autoComplete="new-password" required
          {...newPasswordLimits} placeholder="再输入一次密码" />
      </>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <button className="button primary" type="submit" disabled={busy}>{titles[mode]}</button>
      {!bindUsername && <button type="button" className="auth-switch" disabled={busy}
        onClick={() => change(login ? "reset" : "login")}>{login ? "忘记密码？" : "返回登录"}</button>}
    </form>
  );
}

function PasswordSettings({ username, email }: { username: string; email: string | null }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = new FormData(event.currentTarget);
    const current = String(input.get("current"));
    const next = String(input.get("password"));
    if (next !== input.get("confirm")) {
      setError("两次输入的密码不一致");
      return;
    }
    if (current === next) {
      setError("新密码不能与当前密码相同");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await changePassword(username, current, next);
      setOpen(false);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "修改失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return <div className="password-settings">
    <button type="button" aria-expanded={open} disabled={busy} onClick={() => {
      setOpen(!open); setError(""); setSaved(false);
    }}>
      <LockKeyhole size={17}/>修改密码<ChevronDown size={18}/>
    </button>
    {open && <form className="auth-form" onSubmit={submit} onChange={() => setError("")}>
      <small>修改后，其他设备需要重新登录。</small>
      <input hidden readOnly autoComplete="username" value={email ?? username}/>
      <label htmlFor="current-password">当前密码</label>
      <input id="current-password" name="current" type="password" autoComplete="current-password"
        {...loginLimits} required disabled={busy}/>
      <label htmlFor="new-password">新密码</label>
      <input id="new-password" name="password" type="password" autoComplete="new-password"
        {...newPasswordLimits} required disabled={busy} placeholder="8 至 64 个字符"/>
      <label htmlFor="confirm-password">确认新密码</label>
      <input id="confirm-password" name="confirm" type="password" autoComplete="new-password"
        {...newPasswordLimits} required disabled={busy} placeholder="再输入一次新密码"/>
      {error && <p role="alert">{error}</p>}
      <button className="button primary" type="submit" disabled={busy}>{busy ? "正在修改…" : "确认修改"}</button>
    </form>}
    {saved && <p role="status">密码已修改，其他设备需要重新登录。</p>}
  </div>;
}

export function Account({ admin = false, expanded = false }: { admin?: boolean; expanded?: boolean }) {
  const { data, error, mutate } = useViewer();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function logout() {
    setBusy(true);
    try {
      await mutate(await signOut(), { revalidate: false });
      setMessage("");
    } catch {
      setMessage("未能退出登录，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <Retry onRetry={() => mutate()} />;
  if (!data) return <p role="status">正在读取账号…</p>;
  if (data.username) return (
    <>
      {expanded && data.nickname && <Profile key={data.username} username={data.username} email={data.email}
        nickname={data.nickname} avatar={data.avatar_url} admin={data.admin}/>}
      {expanded && !data.email && !data.admin && <details key={"email-" + data.username} className="email-settings">
        <summary>绑定邮箱</summary>
        <p>绑定后可用邮箱登录和找回密码。绑定前，请妥善保存上方的登录账号。</p>
        <AuthForm bindUsername={data.username}/>
      </details>}
      {expanded && <PasswordSettings key={"password-" + data.username} username={data.username} email={data.email}/>}
      <div className="account">
        {!expanded && <>
          <Avatar username={data.username} src={data.avatar_url} size={38}/>
          <span className="account-id">
            {data.nickname ?? data.email ?? data.username}
            {data.nickname && <small>{data.email ?? data.username}</small>}
          </span>
          {admin && !data.admin && <span>此账号没有管理权限</span>}
          {admin && <Link href="/account">我的账号</Link>}
        </>}
        {data.admin && !admin && <Link href="/admin">管理后台</Link>}
        {expanded && <Link href="/games">去玩小游戏</Link>}
        <button disabled={busy} onClick={logout}>退出登录</button>
        {message && <span role="alert">{message}</span>}
      </div>
    </>
  );
  return <AuthForm admin={admin} />;
}

export function Retry({ onRetry }: { onRetry: () => void }) {
  return <p role="alert" className="retry">服务暂不可用，<button onClick={onRetry}>重新加载</button></p>;
}
