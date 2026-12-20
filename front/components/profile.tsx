"use client";

import Image from "next/image";
import { Camera } from "lucide-react";
import { useState, type FormEvent } from "react";
import { saveProfile, useViewer } from "@/services/api";

const cloudAvatars = ["hello", "wink", "music", "cheer"];

export function defaultAvatar(username: string) {
  // 注册时随机生成的账号名保持不变，改昵称和重置头像都能找回同一朵云。
  let hash = 0;
  for (const char of username) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `/xiaohuanong/${cloudAvatars[hash % cloudAvatars.length]}.webp`;
}

type AvatarProps = { username: string; src: string | null; size?: number };

export function Avatar({ username, src, size = 44 }: AvatarProps) {
  const [failed, setFailed] = useState("");
  return <Image className="member-avatar" alt="" width={size} height={size} unoptimized
    src={src && src !== failed ? src : defaultAvatar(username)}
    onError={() => { if (src) setFailed(src); }} />;
}

type ProfileProps = {
  username: string; email: string | null; admin: boolean; nickname: string; avatar: string | null;
};

export function Profile({ username, email, admin, nickname, avatar }: ProfileProps) {
  const { mutate } = useViewer();
  const [draft, setDraft] = useState<string>();
  const name = draft ?? nickname;
  const [preview, setPreview] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const picture = preview === undefined ? avatar : preview;
  const changed = name.trim() !== nickname || preview !== undefined;

  function select(file?: File) {
    if (!file) return;
    setSaved(false);
    setError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError("请选择不超过 5 MB 的 JPG、PNG 或 WebP 图片。");
      return;
    }
    setBusy(true);
    const reader = new FileReader();
    reader.onload = () => setPreview(String(reader.result));
    reader.onerror = () => setError("读取头像失败，请重新选择。");
    reader.onloadend = () => setBusy(false);
    reader.readAsDataURL(file);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !changed || !name.trim()) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const user = await saveProfile(username, name.trim(), preview ? preview.split(",")[1] : preview);
      await mutate(user, { revalidate: false });
      setDraft(undefined);
      setPreview(undefined);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return <form className="profile-form" onSubmit={submit}>
    <div className="profile-photo">
      <Avatar username={username} src={picture} size={82}/>
      <div>
        <label className="photo-picker"><Camera size={16}/>更换头像
          <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
            onChange={e => { select(e.target.files?.[0]); e.target.value = ""; }}/>
        </label>
        {picture && <button type="button" disabled={busy} onClick={() => {
          setPreview(avatar ? null : undefined); setError(""); setSaved(false);
        }}>恢复默认</button>}
        <small>JPG、PNG 或 WebP，限 5 MB</small>
      </div>
    </div>
    <div className="profile-label">{email ? "邮箱" : "登录账号"}
      <small className="role-label">{admin ? "管理员" : "普通用户"}</small>
    </div>
    <strong className="profile-email">{email ?? username}</strong>
    <label className="profile-label" htmlFor="nickname">昵称<small aria-hidden="true">{name.length} / 20</small></label>
    <input id="nickname" required maxLength={20} value={name} disabled={busy}
      onChange={e => { setDraft(e.target.value); setError(""); setSaved(false); }} />
    {error && <p role="alert">{error}</p>}
    {saved && <p role="status">资料已保存</p>}
    <button className="button primary" type="submit" disabled={!changed || !name.trim() || busy}>保存资料</button>
  </form>;
}
