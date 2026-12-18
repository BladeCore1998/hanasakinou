"use client";

import Image from "next/image";
import { ImageUp, Pin } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import useSWR from "swr";
import { editSong, findCovers, publishSong, type CoverSource, type Song } from "@/services/api";
import { SongCover } from "@/components/song-tools";

type Choice = Awaited<ReturnType<typeof findCovers>>[number];
type Props = { username: string; song?: Song; close: () => void; saved: (message: string) => void };
const sources = {
  all: "全部来源",
  qq: "国内 · QQ 音乐",
  netease: "国内 · 网易云音乐",
  deezer: "国际 · Deezer",
} as const;
type Choose = (item: Choice, data: string) => void;

function Candidate({ item, selected, choose, failed }: {
  item: Choice; selected: boolean; choose: Choose; failed: () => void;
}) {
  const image = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  function select() {
    // 复用已加载的缩略图，按自定义封面保存。
    const img = image.current;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!img || !context) return failed();
    const scale = Math.min(1, 640 / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    choose(item, canvas.toDataURL("image/png"));
  }
  return <button type="button" aria-pressed={selected} onClick={select} disabled={!loaded}>
    <Image ref={image} width={74} height={74} src={item.image} alt=""
      unoptimized loading="eager" crossOrigin="anonymous"
      referrerPolicy="no-referrer" onLoad={() => setLoaded(true)} onError={failed}/>
    <span>{item.title}</span>
    <span>{item.artist}</span>
    <span>{item.album} {item.year}</span>
    <span>{sources[item.source]}</span>
  </button>;
}

function CoverResults({data, error, selected, choose}: {
  data?: Choice[]; error?: Error; selected: string | null; choose: Choose;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const choices = data?.filter(item => !failed.includes(item.id));

  return <section className="art-results" aria-label="封面搜索结果">
    {error ? <p role="status">{error.message}</p> : !choices ? <p role="status">正在查找…</p>
      : !choices.length ? <p role="status">未找到可用封面</p>
      : <div className="art-options">
        {choices.map(item => <Candidate key={item.id} item={item} selected={item.id === selected}
          choose={choose} failed={()=>setFailed(list=>[...list, item.id])}/>)}
      </div>}
  </section>;
}

export default function Publisher({username, song, close, saved}: Props) {
  const [title, setTitle] = useState(song?.title ?? "");
  const [artist, setArtist] = useState(song?.artist);
  const [position, setPosition] = useState(String(song?.position ?? 100));
  const [rangeMax, setRangeMax] = useState(Math.max(200, song?.position ?? 0));
  const [cover,setCover] = useState(song?.cover ?? 1);
  const [release, setRelease] = useState(song?.release_id ?? null);
  const [upload, setUpload] = useState<{ data: string; id?: string } | null>();
  const currentHash = upload === undefined ? song?.cover_hash : null;
  const [source, setSource] = useState<CoverSource>("all");
  const [search, setSearch] = useState(0);
  const [loading,setLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const {data:choices, error:searchError} = useSWR(search ? ["covers", username, title.trim(), source, search] : null,
    () => findCovers(username, title.trim(), source),
    {revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false});
  const first = choices?.[0];
  const suggestion = source !== "all" && first?.title.toLowerCase() === title.trim().toLowerCase()
    ? first.artist.trim().slice(0,100) : "";
  const artistName = artist ?? suggestion;

  function searchCovers() {
    if (!artist?.trim()) setArtist(undefined);
    setNotice("");
    setSearch(n=>title.trim() ? n+1 : 0);
  }

  function chooseFile(file?: File) {
    if (!file) return;
    if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 5*1024*1024) {
      setNotice("请选择不超过 5 MB 的 JPG、PNG 或 WebP 图片。");
      return;
    }
    setLoading(true);
    const reader = new FileReader();
    reader.onload = () => {
      setArtist(artistName);
      setSearch(0);
      setNotice("");
      setRelease(null);
      setUpload({data: String(reader.result)});
    };
    reader.onerror = () => setNotice("读取图片失败，请重新选择。");
    reader.onloadend = () => setLoading(false);
    reader.readAsDataURL(file);
  }

  function choose(item: Choice, data: string) {
    setNotice("");
    if (item.artist.trim()) setArtist(item.artist.trim().slice(0, 100));
    setUpload({id:item.id, data});
    setRelease(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const action = submitter?.getAttribute("value");
    const published = action === "publish" || (action !== "draft" && !!song?.published);
    if (!published && song?.published && !window.confirm("保存为草稿会从前台撤回这首歌，确认继续？")) return;
    const values = {title:title.trim(), artist:artistName.trim(), language:String(form.get("language")).trim(),
      cover, release_id:release, position:Number(form.get("position")), pinned:form.has("pinned"),
      published:song?.published === published ? undefined : published,
      upload:upload ? upload.data.split(",")[1] : upload};
    setBusy(true);
    setError("");
    try {
      if (song) await editSong(username, song, values);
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
        <label>标题<input required maxLength={100} value={title} onChange={e=>{setTitle(e.target.value);setSearch(0);}}/></label>
        <label>歌手<input required maxLength={100} value={artistName} onChange={e=>setArtist(e.target.value)}/></label>
        <label>语言<input name="language" required maxLength={20} defaultValue={song?.language ?? "中文"}/></label>
        <div className="position-field">
          <label htmlFor="song-position">排序值（越小越靠前）</label>
          <input type="range" aria-label="拖动调整排序" min={0} max={rangeMax}
            value={Number(position)} onChange={e=>setPosition(e.target.value)}/>
          <input type="number" id="song-position" name="position" min={0} max={999999}
            value={position} onChange={e=>{
              setPosition(e.target.value);
              setRangeMax(Math.min(999999, Math.max(200, Number(e.target.value))));
            }} required/>
        </div>
        <label className="check-line"><input type="checkbox" name="pinned" defaultChecked={song?.pinned}/>
          <Pin size={16}/>置顶显示</label>
      </div>
      <div className="art-tools">
        <SongCover song={{cover, release_id:release, id:song?.id, cover_hash:currentHash}} preview={upload?.data}/>
        <label>备用插画<select value={cover} onChange={e=>setCover(Number(e.target.value))}>
          {["春蝶","月湖","晴空纸飞机","海边落日"].map((v,i)=><option key={v} value={i+1}>{v}</option>)}
        </select></label>
        <label>封面来源<select value={source} onChange={e=>{
          setSource(e.target.value as CoverSource);
          searchCovers();
        }}>
          {Object.entries(sources).map(([id, label])=><option key={id} value={id}>{label}</option>)}
        </select></label>
        <button type="button" disabled={!title.trim()} onClick={searchCovers}>
          获取封面</button>
        <label className="upload-label"><ImageUp size={16}/>上传封面
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{
            chooseFile(e.target.files?.[0]);e.target.value="";
          }}/>
        </label>
        {(release || upload || currentHash) && <button type="button" onClick={()=>{setRelease(null);setUpload(null);}}>改用插画</button>}
      </div>
      <p className="hint">只按标题搜索，最多显示 3 张封面。点选封面会自动填写歌手，之后可手动修改。也可上传 5 MB 以内的 JPG、PNG、WebP 静态图片。</p>
      {search > 0 && <CoverResults key={search} data={choices} error={searchError}
        selected={upload?.id ?? null} choose={choose}/>}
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
