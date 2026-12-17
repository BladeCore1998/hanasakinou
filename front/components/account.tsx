"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { register, resetPassword, sendCode, signIn, signOut, useViewer } from "@/services/api";

type Mode = "login" | "register" | "reset";
const titles = { login: "登录", register: "注册", reset: "重置密码" };
const newPasswordLimits = { minLength: 8, maxLength: 64 };
// 已有账号可能使用旧规则允许的长密码。
const loginLimits = { minLength: 8, maxLength: 128 };

function AuthForm({ admin }: { admin: boolean }) {
  const { mutate } = useViewer();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState(0);
  const login = mode === "login";

  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => setRemaining(remaining - 1), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);

  function change(next: Mode) {
    setMode(next);
    setNotice("");
    setError("");
    setRemaining(0);
  }

  async function requestCode() {
    if (mode === "login") return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const delivery = await sendCode(email.trim(), mode);
      setRemaining(60);
      setNotice(delivery.preview ? "当前为本地预览，请在 backend/.local-preview/latest.txt 查看验证码，不会发到真实邮箱。" : "验证码已发送，请在 10 分钟内填写。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "发送失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = new FormData(event.currentTarget);
    const password = String(input.get("password"));
    const address = email.trim();
    const code = String(input.get("code") ?? "");
    setError("");
    setNotice("");
    if (!login && password !== input.get("confirm")) {
      setError("两次输入的密码不一致");
      return;
    }
    setBusy(true);
    try {
      if (mode === "reset") {
        await resetPassword(address, code, password);
        change("login");
        setNotice("密码已更新，请使用新密码登录。");
      } else {
        const user = login ? await signIn(address, password) : await register(address, code, password);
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
      ) : !admin && (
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
        disabled={busy} value={email} onChange={e => setEmail(e.target.value)} />
      {!login && <>
        <label htmlFor="code">邮箱验证码</label>
        <div className="code-line">
          <input id="code" name="code" required inputMode="numeric" autoComplete="one-time-code"
            maxLength={4} pattern="[0-9]{4}" placeholder="4 位数字" />
          <button type="button" disabled={busy || remaining > 0 || !email.trim()}
            onClick={event => {
              const field = event.currentTarget.form?.elements.namedItem("identity") as HTMLInputElement;
              if (field.reportValidity()) void requestCode();
            }}>
            {remaining ? remaining + " 秒后重发" : "获取验证码"}
          </button>
        </div>
      </>}
      <label htmlFor="password">{mode === "reset" ? "新密码" : "密码"}</label>
      <input key={mode} id="password" name="password" type="password" required
        {...(login ? loginLimits : newPasswordLimits)}
        autoComplete={login ? "current-password" : "new-password"} placeholder={login ? "请输入密码" : "8 至 64 个字符"} />
      {!login && <>
        <label htmlFor="confirm">确认密码</label>
        <input id="confirm" type="password" name="confirm" autoComplete="new-password" required
          {...newPasswordLimits} placeholder="再输入一次密码" />
      </>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <button className="button primary" type="submit" disabled={busy}>{titles[mode]}</button>
      <button type="button" className="auth-switch" disabled={busy}
        onClick={() => change(login ? "reset" : "login")}>{login ? "忘记密码？" : "返回登录"}</button>
    </form>
  );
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
    <div className="account">
      <span>{data.email || data.username}{admin && !data.admin && " · 此账号没有管理权限"}</span>
      {(expanded || admin) && <small className="role-label">{data.admin ? "管理员" : "普通用户"}</small>}
      {data.admin && !admin && <Link href="/admin">管理后台</Link>}
      {expanded && <Link href="/games">去玩小游戏</Link>}
      <button disabled={busy} onClick={logout}>退出登录</button>
      {message && <span role="alert">{message}</span>}
    </div>
  );
  if (expanded || admin) return <AuthForm admin={admin} />;
  return <div className="account"><details><summary>登录后跨设备收藏</summary><AuthForm admin={false} /></details></div>;
}

export function Retry({ onRetry }: { onRetry: () => void }) {
  return <p role="alert" className="retry">服务暂不可用，<button onClick={onRetry}>重新加载</button></p>;
}
