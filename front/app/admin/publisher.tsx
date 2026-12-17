"use client";

import Image from "next/image";
import { useState, type FormEvent } from "react";
import { editSong, findCovers, publishSong, type Song } from "@/services/api";
import { artwork, SongCover } from "@/components/song-tools";

type Choice = Awaited<ReturnType<typeof findCovers>>[number];
type Props = { username: string; song?: Song; close: () => void; saved: (id: string) => void };

function Candidate({ item, selected, choose, failed }: {
  item: Choice; selected: boolean; choose: () => void; failed: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  return <button type="button" aria-pressed={selected} onClick={choose} disabled={!loaded}>
    <Image width={74} height={74} src={artwork(item.id)} alt="" unoptimized loading="eager"
      referrerPolicy="no-referrer" onLoad={() => setLoaded(true)} onError={failed}/>
    <span>{item.album} {item.year}</span>
  </button>;
}

export default function Publisher({username, song, close, saved}: Props) {
  const [title, setTitle] = useState(song?.title ?? "");
  const [artist, setArtist] = useState(song?.artist ?? "");
  const [cover,setCover] = useState(song?.cover ?? 1);
  const [release, setRelease] = useState(song?.release_id ?? null);
  const [choices,setChoices] = useState<Choice[] | null>(null);
  const [loading,setLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");

  function resetSearch() {
    setChoices(null);
    setNotice("");
    setRelease(null);
  }

  async function search() {
    setLoading(true);
    setChoices(null);
    setNotice("");
    try {
      setChoices(await findCovers(username,title.trim(),artist.trim()));
    } catch {
      setNotice("暂时无法获取封面，请稍后重试，也可直接使用站内插画。");
    } finally {
      setLoading(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const id = song?.id ?? String(form.get("id")).trim();
    const values = {id, title:title.trim(), artist:artist.trim(), language:String(form.get("language")).trim(),
      cover, release_id:release};
    setBusy(true);
    setError("");
    try {
      if (song) await editSong(username, id, values);
      else await publishSong(username, values);
      saved(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return <form className="song-editor" onSubmit={save}>
    <h2>{song ? "编辑歌曲" : "新增歌曲"}</h2>
    <fieldset disabled={busy || loading}>
      <div className="song-fields">
        <label>标题<input required maxLength={100} value={title} onChange={e=>{setTitle(e.target.value);resetSearch();}}/></label>
        <label>歌手<input required maxLength={100} value={artist} onChange={e=>{setArtist(e.target.value);resetSearch();}}/></label>
        <label>语言<input name="language" required maxLength={20} defaultValue={song?.language ?? "中文"}/></label>
        <label>歌曲编号<input name="id" required pattern="[a-z0-9_\-]{1,64}" maxLength={64}
          placeholder="英文小写、数字、连字符或下划线" defaultValue={song?.id} readOnly={!!song}/></label>
      </div>
      <div className="art-tools">
        <SongCover song={{cover, release_id:release}}/>
        <label>备用插画<select value={cover} onChange={e=>setCover(Number(e.target.value))}>
          {["春蝶","月湖","晴空纸飞机","海边落日"].map((v,i)=><option key={v} value={i+1}>{v}</option>)}
        </select></label>
        <button type="button" onClick={search} disabled={!title.trim() || !artist.trim()}>
          {loading ? "正在查找…" : "获取封面"}</button>
        {release && <button type="button" onClick={()=>setRelease(null)}>改用插画</button>}
      </div>
      <p className="hint">按标题和歌手查询 MusicBrainz。点选可用封面后保存，缺图时显示备用插画。</p>
      {choices && choices.length > 0 && <div className="art-options">
        {choices.map(item=><Candidate key={item.id} item={item} selected={item.id===release}
          choose={()=>setRelease(item.id)}
          failed={()=>setChoices(list=>list?.filter(i=>i.id!==item.id) ?? null)}/>)}
      </div>}
      {choices?.length === 0 && <p role="status">未找到可用封面，请核对歌名和原唱，或使用站内插画。</p>}
      {notice && <p role="alert">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="manager-actions">
        <button className="solid" type="submit">{busy ? "保存中…" : song ? "保存修改" : "发布"}</button>
        <button type="button" onClick={close}>取消</button>
      </div>
    </fieldset>
  </form>;
}
