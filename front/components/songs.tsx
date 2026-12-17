"use client";

import { Check, Copy, Heart, Shuffle, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useSyncExternalStore } from "react";
import { saveFavorite, useCatalog, useViewer } from "@/services/api";
import { Account, Retry } from "./account";
import { Section } from "./section";
import { matches, pageOf, pageSize, Pagination, SongCover, SongSearch } from "./song-tools";

function randomIndex(length: number) {
  return Math.floor(Math.random() * length);
}

const key = "hanasakinou:favorites";
function subscribe(change: () => void) {
  window.addEventListener("storage", change);
  window.addEventListener(key, change);
  return () => {
    window.removeEventListener("storage", change);
    window.removeEventListener(key, change);
  };
}

function readFavorites() {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function Songs({ mode = "all" }: { mode?: "preview" | "all" | "favorites" }) {
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const catalog = useCatalog();
  const viewer = useViewer();
  const songs = catalog.data?.songs ?? [];
  const username = viewer.data?.username;
  const saved = useSyncExternalStore(subscribe, readFavorites, () => "");
  const favorites = new Set(username ? viewer.data?.favorites : saved.split(",").filter(Boolean));
  const preview = mode === "preview";
  const onlySaved = mode === "favorites";
  const [requested, setPage] = useState(1);
  const [pick, setPick] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const toolbar = useRef<HTMLDivElement>(null);
  const filtered = (onlySaved && !viewer.data ? [] : songs).filter(song =>
    (!onlySaved || favorites.has(song.id)) && matches(song, query));
  const page = pageOf(filtered.length, requested);
  const offset = (page - 1) * pageSize;
  const visible = preview ? songs.slice(0,3) : filtered.slice(offset, offset + pageSize);
  const chosen = filtered.find(song => song.id === pick);

  function draw() {
    const pool = filtered.length > 1 ? filtered.filter(song => song.id !== pick) : filtered;
    if (!pool.length) return;
    setPick(pool[randomIndex(pool.length)].id);
    setCopyStatus("");
  }

  async function copyRequest(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("已复制");
    } catch {
      setCopyStatus("请长按或选中文字复制");
    }
  }

  async function toggle(id: string) {
    setError("");
    if (username) {
      setBusy(true);
      try {
        await viewer.mutate(saveFavorite(username, id, !favorites.has(id)), { revalidate: false });
      } catch {
        setError("未能确认收藏状态，请刷新后重试。");
        void viewer.mutate();
      } finally {
        setBusy(false);
      }
      return;
    }
    const next = new Set(favorites);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    try {
      localStorage.setItem(key, [...next].join(","));
      window.dispatchEvent(new Event(key));

    } catch {
      setError("无法保存收藏，请检查浏览器的存储权限。");
    }
  }

  return (
    <Section name={onlySaved ? "favorites" : "songs"} preview={preview} demo={songs.some(song => song.demo)}>
      {!preview && <div className="song-tools" ref={toolbar}>
        <SongSearch value={query} change={value => { setQuery(value); setPage(1); setPick(""); }} />
        <button className="draw" disabled={!filtered.length} onClick={draw}>
          <Shuffle size={17} />{chosen && filtered.length > 1 ? "再抽一首" : "随机点歌"}
        </button>
      </div>}
      {chosen && <div className="picked" aria-live="polite">
        <SongCover song={chosen} />
        <div className="pick-copy"><small>今天就听这首</small>
          <strong>点歌 {chosen.title} - {chosen.artist}</strong>
          {copyStatus && <small role="status">{copyStatus}</small>}
        </div>
        <button onClick={() => copyRequest("点歌 " + chosen.title + " - " + chosen.artist)}>
          {copyStatus === "已复制" ? <Check size={16}/> : <Copy size={16}/>}复制点歌
        </button>
        <button aria-label="关闭点歌结果" onClick={() => setPick("")}><X size={17}/></button>
      </div>}
      {onlySaved && <Account />}
      {onlySaved && viewer.data && <p className="hint">{username ? "正在显示账号收藏。" : "游客收藏保存在当前浏览器中，与账号收藏分开。"}</p>}
      {catalog.error && <Retry onRetry={() => catalog.mutate()} />}
      {viewer.error && !onlySaved && !catalog.error && <Retry onRetry={() => viewer.mutate()} />}
      {!catalog.data && !catalog.error && <p role="status" className="empty">正在读取歌单…</p>}
      {error && <p role="alert">{error}</p>}
      <ul>
        {visible.map(({ id, title, artist, language, cover, release_id }) => (
          <li className="song" key={id}>
            <SongCover song={{cover, release_id}} />
            <div><strong>{title}</strong><small>{artist}</small></div>
            <span className="tag">{language}</span>
            <button disabled={busy || !viewer.data || !!viewer.error} aria-label={"收藏 " + title} aria-pressed={favorites.has(id)} onClick={() => toggle(id)}>
              <Heart size={20} fill={favorites.has(id) ? "currentColor" : "none"} />
            </button>
          </li>
        ))}
      </ul>
      {!preview && <Pagination page={page} total={filtered.length} change={next => {
        setPage(next);
        toolbar.current?.scrollIntoView({block:"nearest"});
      }} />}
      {catalog.data && viewer.data && !visible.length && <p className="empty" role="status">
        {onlySaved && !query ? <>还没有收藏歌曲，<Link href="/songs">去逛逛歌单</Link></> : "没有找到歌曲"}
      </p>}
    </Section>
  );
}

