"use client";

import { useState } from "react";
import { Download, FileDown, FileUp } from "lucide-react";
import { exportSongs, importSongs } from "@/services/api";

type Props = { username: string; close: () => void; saved: (message: string) => void };
type Preview = Awaited<ReturnType<typeof importSongs>> & {content:string; name:string};

export default function Transfer({username,close,saved}: Props) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [preview,setPreview] = useState<Preview>();
  const [overwrite,setOverwrite] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch(err) {
      setError(err instanceof Error ? err.message : "操作失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  function download(template: boolean) {
    return run(async()=>{
      const {content} = await exportSongs(username,template);
      const url = URL.createObjectURL(new Blob(["\ufeff",content], {type:"text/csv;charset=utf-8"}));
      const link = document.createElement("a");
      link.href = url;
      link.download = template ? "歌单导入模板.csv" : "花咲浓歌单.csv";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
  }

  function inspect(file: File) {
    setOverwrite(false);
    setPreview(undefined);
    return run(async()=>{
      if (file.size > 1024*1024) throw new Error("文件超过 1 MB，请拆分后导入。");
      let content: string;
      try {
        content = new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      } catch {
        throw new Error("无法读取文件，请另存为 CSV UTF-8 格式。");
      }
      const result = await importSongs(username, content, true);
      setPreview({...result, content, name:file.name});
    });
  }

  function confirmImport() {
    if (!preview) return;
    return run(async()=>{
      const result = await importSongs(username, preview.content, false, overwrite);
      saved("导入成功，新增 " + result.created + " 首，更新 " + result.updated + " 首。");
    });
  }

  return <div className="song-editor transfer">
    <h2>批量导入导出</h2>
    <fieldset disabled={busy}>
      <div className="manager-actions">
        <button className="subtle" onClick={()=>download(true)}><FileDown size={17}/>下载模板</button>
        <button className="subtle" onClick={()=>download(false)}><Download size={17}/>导出全部歌曲</button>
      </div>
      <p className="hint">导出包含草稿、排序、置顶和发行编号，不含图片文件。覆盖时会保留自定义封面，填写发行编号则改用专辑封面。</p>
      <label className="upload-label"><FileUp size={21}/>选择 CSV 文件
        <input type="file" accept=".csv,text/csv" onChange={event=>{
          const file = event.target.files?.[0];
          if (file) void inspect(file);
          event.target.value="";
        }}/>
      </label>
      <p className="hint">使用 UTF-8 编码，每次最多 1 MB、1000 首。标题、歌手、语言必填。歌曲编号留空会自动生成并新增歌曲，更新时请保留原编号。排序默认为 100，置顶填“是”或“否”，备用插画填 1 至 4。状态留空会存为草稿。</p>
      {busy && <p role="status">正在处理…</p>}
      {error && <p role="alert">{error}</p>}
      {preview && <div className="import-preview">
        <strong>{preview.name}</strong>
        <p>新增 {preview.created} 首，覆盖 {preview.updated} 首。导入后 {preview.published} 首发布，{preview.created+preview.updated-preview.published} 首为草稿。</p>
        {preview.updated > 0 && <label className="check-line"><input type="checkbox" checked={overwrite}
          onChange={event=>setOverwrite(event.target.checked)}/>确认覆盖相同编号的歌曲及发布状态</label>}
      </div>}
      <div className="manager-actions">
        <button className="solid" disabled={!preview || (preview.updated>0 && !overwrite)} onClick={confirmImport}>确认导入</button>
        <button onClick={close}>返回歌单</button>
      </div>
    </fieldset>
  </div>;
}
