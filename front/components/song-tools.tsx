"use client";

import Image from "next/image";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useState, type CSSProperties } from "react";
import type { Song } from "@/services/api";

export function artwork(id: string) {
  return "https://coverartarchive.org/release/" + encodeURIComponent(id) + "/front-250";
}

type Art = Pick<Song,"cover"|"release_id"> & Partial<Pick<Song,"id"|"cover_hash">>;
/** place 是这首歌在歌单里的位置，新皮肤按它从 public/nou/garden/song-art.webp 的九格里取一张当默认封面。 */
export function SongCover({ song, preview, place = 0 }: { song: Art; preview?: string; place?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = preview || (song.cover_hash && song.id
    ? "/api/v1/songs/" + encodeURIComponent(song.id) + "/cover/" + song.cover_hash
    : song.release_id && artwork(song.release_id));
  const cell = { "--col": place % 3 * 50 + "%", "--row": Math.floor(place % 9 / 3) * 50 + "%" } as CSSProperties;
  return <span className={"cover cover-" + song.cover} style={cell}>
    {src && src !== failed && <Image src={src} alt="" width={50} height={50} unoptimized
      referrerPolicy="no-referrer" onError={() => setFailed(src)} />}
  </span>;
}

export function SongSearch({ value, change, label = "搜索歌名或歌手" }:
  { value: string; change: (value: string) => void; label?: string }) {
  return <label className="search"><Search size={18} />
    <input type="search" aria-label={label} placeholder={label} value={value} maxLength={254}
      onChange={e => change(e.target.value)} />
  </label>;
}

export function matches(song: Song, query: string) {
  return (song.title + " " + song.artist).toLowerCase().includes(query.trim().toLowerCase());
}

export const pageSize = 8;
export function pageOf(count: number, requested: number) {
  return Math.min(requested, Math.max(1, Math.ceil(count / pageSize)));
}

export function Pagination({ total, page, change, size = pageSize, unit = "首" }: {
  total: number; page: number; change: (page: number) => void; size?: number; unit?: string;
}) {
  const pages = Math.ceil(total / size);
  if (!total) return null;
  const start = Math.max(1, Math.min(page - 1, pages - 2));
  return <div className="pager" role="group" aria-label="分页">
    <span>共 {total} {unit}</span>
    {pages > 1 && <>
      <button aria-label="上一页" disabled={page === 1} onClick={() => change(page - 1)}><ChevronLeft size={16} /></button>
      {Array.from({length: Math.min(3,pages)}, (_,i) => start+i).map(n =>
        <button key={n} aria-label={"第 " + n + " 页"} aria-current={page === n ? "page" : undefined}
          onClick={() => change(n)}>{n}</button>)}
      <button aria-label="下一页" disabled={page === pages} onClick={() => change(page + 1)}><ChevronRight size={16} /></button>
      {pages > 3 && <span>{page} / {pages}</span>}
    </>}
  </div>;
}
