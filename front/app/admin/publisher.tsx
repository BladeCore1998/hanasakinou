"use client";

import Image from "next/image";
import { ImageUp, Pin } from "lucide-react";
import { useState, type FormEvent } from "react";
import { editSong, findCovers, publishSong, type Song } from "@/services/api";
import { artwork, SongCover } from "@/components/song-tools";

type Choice = Awaited<ReturnType<typeof findCovers>>[number];
type Props = { username: string; song?: Song; close: () => void; saved: (message: string) => void };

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
  const [upload, setUpload] = useState<string | null>();
  const currentHash = upload === undefined ? song?.cover_hash : null;
  const [choices,setChoices] = useState<Choice[] | null>(null);
  const [loading,setLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");

  function chooseFile(file?: File) {
    if (!file) return;
    if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 5*1024*1024) {
      setNotice("请选择不超过 5 MB 的 JPG、PNG 或 WebP 图片。");
      return;
    }
    setLoading(true);
    const reader = new FileReader();
    reader.onload = () => {
      resetSearch();
      setUpload(String(reader.result));
    };
    reader.onerror = () => setNotice("读取图片失败，请重新选择。");
    reader.onloadend = () => setLoading(false);
    reader.readAsDataURL(file);
  }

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
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const published = submitter?.getAttribute("value") === "publish";
    if (!published && song?.published && !window.confirm("保存为草稿会从前台撤回这首歌，确认继续？")) return;
    const values = {id, title:title.trim(), artist:artist.trim(), language:String(form.get("language")).trim(),
      cover, release_id:release, position:Number(form.get("position")), pinned:form.has("pinned"), published,
      upload:upload ? upload.split(",")[1] : upload};
    setBusy(true);
    setError("");
    try {
      if (song) await editSong(username, id, values);
      else await publishSong(username, values);
      saved(!published ? "草稿已保存" : song?.published ? "修改已保存" : "发布成功");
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
        <label>排序值（越小越靠前）<input type="number" name="position" min={0} max={999999}
          defaultValue={song?.position ?? 100} required/></label>
        <label className="check-line"><input type="checkbox" name="pinned" defaultChecked={song?.pinned}/>
          <Pin size={16}/>置顶显示</label>
      </div>
      <div className="art-tools">
        <SongCover song={{cover, release_id:release, id:song?.id, cover_hash:currentHash}} preview={upload ?? undefined}/>
        <label>备用插画<select value={cover} onChange={e=>setCover(Number(e.target.value))}>
          {["春蝶","月湖","晴空纸飞机","海边落日"].map((v,i)=><option key={v} value={i+1}>{v}</option>)}
        </select></label>
        <button type="button" onClick={search} disabled={!title.trim() || !artist.trim()}>
          {loading ? "正在查找…" : "获取封面"}</button>
        <label className="upload-label"><ImageUp size={16}/>上传封面
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{
            chooseFile(e.target.files?.[0]);e.target.value="";
          }}/>
        </label>
        {(release || upload || currentHash) && <button type="button" onClick={()=>{setRelease(null);setUpload(null);}}>改用插画</button>}
      </div>
      <p className="hint">可按标题和歌手查询 MusicBrainz，或上传 5 MB 以内的 JPG、PNG、WebP 静态图片。缺图时显示备用插画。</p>
      {choices && choices.length > 0 && <div className="art-options">
        {choices.map(item=><Candidate key={item.id} item={item} selected={item.id===release}
          choose={()=>{setUpload(null);setRelease(item.id);}}
          failed={()=>setChoices(list=>list?.filter(i=>i.id!==item.id) ?? null)}/>)}
      </div>}
      {choices?.length === 0 && <p role="status">未找到可用封面，请核对歌名和原唱，或使用站内插画。</p>}
      {notice && <p role="alert">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="manager-actions">
        <button className="solid" type="submit" value="publish">{busy ? "保存中…" : song?.published ? "保存修改" : "发布"}</button>
        <button className="subtle" type="submit" value="draft">{song?.published ? "撤回并保存草稿" : "保存草稿"}</button>
        <button type="button" onClick={close}>取消</button>
      </div>
    </fieldset>
  </form>;
}
