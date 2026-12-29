"use client";

import { Check, Copy, Music2, Pin, Shuffle, X } from "lucide-react";
import { useRef, useState } from "react";
import { useCatalog } from "@/services/api";
import { useAppearance } from "./nou/garden";
import { Retry } from "./account";
import { matches, pageOf, pageSize, Pagination, SongCover, SongSearch } from "./song-tools";

function randomIndex(length: number) {
  return Math.floor(Math.random() * length);
}

export function Songs() {
  const appearance = useAppearance();
  const result = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("default");
  const catalog = useCatalog();
  const songs = catalog.data?.songs ?? [];
  const [requested, setPage] = useState(1);
  const [pick, setPick] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const toolbar = useRef<HTMLDivElement>(null);
  const filtered = songs.filter(song => matches(song, query));
  if (order === "title" || order === "artist") {
    filtered.sort((a,b) => Number(b.pinned) - Number(a.pinned) || a[order].localeCompare(b[order], "zh-CN"));
  }
  const page = pageOf(filtered.length, requested);
  const offset = (page - 1) * pageSize;
  const visible = filtered.slice(offset, offset + pageSize);
  const chosen = filtered.find(song => song.id === pick);
  const place = (id: string) => songs.findIndex(song => song.id === id); // 搜索和排序后封面不变

  function draw() {
    const pool = filtered.length > 1 ? filtered.filter(song => song.id !== pick) : filtered;
    if (!pool.length) return;
    setPick(pool[randomIndex(pool.length)].id);
    setCopyStatus("");
  }

  function requestSong(id: string) {
    setPick(id);
    setCopyStatus("");
    requestAnimationFrame(() => {
      result.current?.scrollIntoView({ block: "nearest" });
      result.current?.querySelector("button")?.focus({ preventScroll: true });
    });
  }

  async function copyRequest(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("已复制");
    } catch {
      setCopyStatus("请长按或选中文字复制");
    }
  }

  return (
    <section className="panel">
      <div className="section-title">
        <Music2 size={24} />
        <h1>歌单</h1>
        {songs.some(song => song.demo) && <small>示例</small>}
      </div>
      <div className="song-tools" ref={toolbar}>
        <SongSearch value={query} change={value => { setQuery(value); setPage(1); setPick(""); }} />
        <select aria-label="歌曲排序" className="song-order" value={order}
          onChange={event=>{setOrder(event.target.value);setPage(1);}}>
          <option value="default">默认排序</option>
          <option value="title">按歌名</option>
          <option value="artist">按歌手</option>
        </select>
        <button className="draw" disabled={!filtered.length} onClick={draw}>
          <Shuffle size={17} />{chosen && filtered.length > 1 ? "再抽一首" : "随机点歌"}
        </button>
      </div>
      {chosen && <div ref={result} className="picked" aria-live="polite">
        <SongCover song={chosen} place={place(chosen.id)} />
        <div className="pick-copy"><small>今天就听这首</small>
          <strong>点歌 {chosen.title} - {chosen.artist}</strong>
          {copyStatus && <small role="status">{copyStatus}</small>}
        </div>
        <button onClick={() => copyRequest("点歌 " + chosen.title + " - " + chosen.artist)}>
          {copyStatus === "已复制" ? <Check size={16}/> : <Copy size={16}/>}复制点歌
        </button>
        <button aria-label="关闭点歌结果" onClick={() => setPick("")}><X size={17}/></button>
      </div>}
      {catalog.error && <Retry onRetry={() => catalog.mutate()} />}
      {!catalog.data && !catalog.error && <p role="status" className="empty">正在读取歌单…</p>}
      <ul>
        {visible.map(({ id, title, artist, language, cover, release_id, pinned, cover_hash }) => (
          <li className="song" key={id}>
            <SongCover song={{id, cover, release_id, cover_hash}} place={place(id)} />
            <div><strong>{title}</strong><small>{pinned && <span className="pinned"><Pin size={12}/>置顶</span>}{artist}</small></div>
            <span className="tag">{language}</span>
            {appearance && <button type="button" className="ask" aria-label={"点歌 " + title}
              onClick={() => requestSong(id)}>点歌</button>}
          </li>
        ))}
      </ul>
      <Pagination page={page} total={filtered.length} change={next => {
        setPage(next);
        toolbar.current?.scrollIntoView({block:"nearest"});
      }} />
      {catalog.data && !visible.length && <p className="empty" role="status">没有找到歌曲</p>}
    </section>
  );
}

