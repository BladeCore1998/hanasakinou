import { request } from "@/services/api";
import { game, decide, uploadProgress, type Game, type GameDetails } from "@/services/games";

type Part = {path:string;blob:Blob};
const MB = 1_000_000;
export const SINGLE_MB = 100, TOTAL_MB = 500;
function check(path:string,size:number,total:number) {
  if (size>SINGLE_MB*MB) throw Error(`${path} 超过单文件 ${SINGLE_MB} MB 限制`);
  if (total+size>TOTAL_MB*MB) throw Error(`游戏展开后不能超过 ${TOTAL_MB} MB`);
}

async function unpack(zip:File) {
  const { ZipReader, BlobReader } = await import("@zip.js/zip.js");
  const reader = new ZipReader(new BlobReader(zip));
  const result:Part[] = [];
  let total=0;
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      const path=entry.filename;
      if (entry.directory || path.startsWith("__MACOSX/") || path.endsWith(".DS_Store")) continue;
      if (entry.encrypted) throw Error("请上传未加密的 ZIP");
      if (result.length>=200) throw Error("游戏文件不能超过 200 个");
      check(path,entry.uncompressedSize,total);
      let size=0;
      const chunks:BlobPart[]=[];
      await entry.getData(new WritableStream<Uint8Array>({
        write(chunk) {
          size+=chunk.byteLength;
          check(path,size,total);
          chunks.push(chunk.slice());
        }
      }),{checkSignature:true});
      total+=size;
      result.push({path,blob:new Blob(chunks)});
    }
    return result;
  } finally { await reader.close(); }
}

export async function prepare(files:File[]) {
  if (!files.length) throw Error("请选择作品文件");
  let parts:Part[];
  if (files[0].webkitRelativePath) {
    parts=files.filter(f=>f.name!==".DS_Store").map(blob=>({
      path:blob.webkitRelativePath.split("/").slice(1).join("/"),blob
    }));
  } else if (/\.html$/i.test(files[0].name)) {
    parts=[{path:"index.html",blob:files[0]}];
  } else if (/\.zip$/i.test(files[0].name)) {
    parts=await unpack(files[0]);
  } else throw Error("请选择 HTML、ZIP 或游戏目录");
  if (parts.length>200) throw Error("游戏文件不能超过 200 个");
  if (!parts.some(p=>p.path==="index.html" && p.blob.size)) throw Error("请将 index.html 放在根目录，检查是否多套了一层文件夹");
  let total=0;
  const names=new Set<string>();
  for (const {path,blob} of parts) {
    check(path,blob.size,total);
    if (path.length>180 || /[\\:?#%]/.test(path) || path.split("/").some(p=>!p||p==="."||p===".."))
      throw Error("文件路径无效："+path);
    if (names.has(path.toLowerCase())) throw Error("文件名重复："+path);
    if (path.toLowerCase()==="hana-sdk.js") throw Error("hana-sdk.js 由平台提供，无需打包");
    names.add(path.toLowerCase());
    total+=blob.size;
  }
  return parts;
}

const CHUNK = 4 * 1024 * 1024;
const SMALLER_CHUNKS = [1024,512,256,128,64,32].map(kib=>kib*1024);
const RETRY_SECONDS = [1,2,4];

function waitForRetry(seconds:number, signal:AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>{
      signal.removeEventListener("abort",abort);
      resolve();
    },seconds*1000);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort",abort,{once:true});
  });
}

async function digest(blob:Blob) {
  if (!crypto.subtle) throw Error("请使用 HTTPS 或本机地址上传作品");
  const bytes=await crypto.subtle.digest("SHA-256",await blob.arrayBuffer());
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}

type Options = {
  user:string;details:GameDetails;files:File[];previous?:Game;resume?:Game;
  signal:AbortSignal;progress:(msg:string)=>void;started:(draft:Game)=>void;finishing:()=>void;
};

export async function upload({user,details,files,previous,resume,signal,progress,started,finishing}:Options) {
  progress("正在本地检查文件…");
  const parts=await prepare(files);
  const manifest:{path:string;size:number;sha256:string}[]=[];
  for (const {path,blob} of parts) {
    signal.throwIfAborted();
    manifest.push({path,size:blob.size,sha256:await digest(blob)});
  }
  signal.throwIfAborted();
  const draft=resume ?? await request("games/versions",game,"POST",{
    ...details,game_id:previous?.id,previous_version:previous?.version,files:manifest
  },user);
  started(draft);
  signal.throwIfAborted();
  const saved=resume ? await uploadProgress(user,draft.version) :
    manifest.map(item=>({...item,offset:0,complete:false,prefix:null}));
  const byPath=new Map(parts.map((part,i)=>[part.path,{...part,...manifest[i]}]));
  if (saved.length!==parts.length) throw Error("文件数量不同，请重新选择原作品");
  const queue:(Part & {index:number;offset:number})[]=[];
  for (const [index,item] of saved.entries()) {
    const part=byPath.get(item.path);
    if (!part || part.size!==item.size || (item.sha256 && part.sha256!==item.sha256) ||
        (item.prefix && await digest(part.blob.slice(0,item.offset))!==item.prefix)) {
      throw Error("文件与原作品不一致："+item.path);
    }
    if (!item.complete) queue.push({...part,index,offset:item.offset});
  }
  const total=saved.reduce((n,f)=>n+f.size,0);
  let sent=saved.reduce((n,f)=>n+f.offset,0);
  const report=()=>progress("已上传 "+Math.floor(100*sent/total)+"% · "+(sent/MB).toFixed(1)+" / "+(total/MB).toFixed(1)+" MB");
  report();
  const stop=new AbortController();
  const transfer=AbortSignal.any([signal,stop.signal]);
  let chunkSize=CHUNK;
  async function worker() {
    for (let next=queue.shift();next;next=queue.shift()) {
      const {blob,index,path}=next;
      let offset=next.offset, retries=0;
      do {
        transfer.throwIfAborted();
        const chunk=blob.slice(offset,offset+chunkSize);
        const result=await fetch("/api/v1/games/versions/"+draft.version+"/files/"+index+"?offset="+offset,{
          method:"PUT", headers:{"X-Hana-Client":"web","X-Hana-Account":user,"Content-Type":"application/octet-stream"},
          signal:AbortSignal.any([transfer,AbortSignal.timeout(60_000)]),body:chunk
        });
        if (!result.ok) {
          const body=await result.json().catch(()=>null);
          if (result.status===429) {
            const retryAfter=Number(result.headers.get("Retry-After"));
            if (retries>=RETRY_SECONDS.length || retryAfter>60)
              throw Error("上传繁忙，请稍后继续上传："+path);
            const seconds=Math.max(RETRY_SECONDS[retries],retryAfter || 0);
            retries++;
            progress("上传繁忙，"+seconds+" 秒后自动重试（"+retries+"/"+RETRY_SECONDS.length+"）");
            await waitForRetry(seconds,transfer);
            continue;
          }
          // 后端校验失败会返回 detail。网关拒绝的分块从原偏移重试，两路上传共用较小的上限。
          if (result.status===413 && !body?.detail) {
            const smaller=SMALLER_CHUNKS.find(size=>size<chunk.size);
            if (!smaller) throw Error("请联系管理员检查服务器上传限制（413）："+path);
            chunkSize=Math.min(chunkSize,smaller);
            continue;
          }
          throw Error((body?.detail||"上传失败")+"："+path);
        }
        offset+=chunk.size;
        retries=0;
        sent+=chunk.size;
        report();
      } while(offset<blob.size);
    }
  }
  try {
    await Promise.all([worker(),worker()]);
  } finally {
    stop.abort();
  }
  signal.throwIfAborted();
  finishing();
  progress("正在保存草稿…");
  await decide(user,draft.version,"finish");
}
