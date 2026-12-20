import qrcode from "qrcode-generator";
import type { Game } from "@/services/games";

// 所有坐标均为 1080 × 1350 海报像素，与预览大小、设备像素比无关。
function drawCode(ctx:CanvasRenderingContext2D,url:string) {
  const qr=qrcode(0,"Q");
  qr.addData(url);
  qr.make();
  const count=qr.getModuleCount();
  // 每个模块占整数像素，四周至少保留四个模块宽的白边。
  const scale=Math.floor(350/(count+8));
  const inset=Math.floor((350-count*scale)/2);
  ctx.fillStyle="white";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(678,974,350,350,22);
  else ctx.rect(678,974,350,350);
  ctx.fill();
  ctx.fillStyle="#241639";
  for (let y=0;y<count;y++) for (let x=0;x<count;x++) {
    if (qr.isDark(y,x)) ctx.fillRect(678+inset+x*scale,974+inset+y*scale,scale,scale);
  }
}

function lines(ctx:CanvasRenderingContext2D,value:string,width:number,limit:number) {
  const text=value.replace(/\s+/g," ").trim();
  const chars=typeof Intl.Segmenter==="function"
    ? Array.from(new Intl.Segmenter("zh-CN").segment(text),s=>s.segment) : Array.from(text);
  const rows:string[]=[];
  const fits=(s:string)=>ctx.measureText(s).width<=width;
  while (chars.length && rows.length<limit) {
    let n=0;
    while (n<chars.length && fits(chars.slice(0,n+1).join(""))) n++;
    if (n<chars.length && rows.length===limit-1) {
      while (n && !fits(chars.slice(0,n).join("")+"…")) n--;
      rows.push(chars.slice(0,n).join("").trimEnd()+"…");
      break;
    }
    if (n<chars.length) {
      // 两句短文尽量在句号处换行，长文避免标点落在下一行开头。
      let stop=n-1;
      while (stop>=0 && !"。！？；".includes(chars[stop])) stop--;
      if (stop>=0 && fits(chars.slice(stop+1).join(""))) n=stop+1;
      else if ("，。！、；：？）」』》".includes(chars[n])) n--;
    }
    rows.push(chars.splice(0,Math.max(n,1)).join("").trim());
  }
  return rows;
}

function loadImage(src:string) {
  return new Promise<HTMLImageElement|null>(resolve=>{
    const image=new Image();
    const timeout=setTimeout(()=>{ image.removeAttribute("src");resolve(null); },8000);
    image.onload=()=>{clearTimeout(timeout);resolve(image);};
    image.onerror=()=>{clearTimeout(timeout);resolve(null);};
    image.src=src;
  });
}

export async function makePoster(game:Game,url:string,defaultCover:string,local:boolean) {
  const [cover,pad]=await Promise.all([
    game.cover_url ? loadImage(game.cover_url).then(img=>img ?? loadImage(defaultCover)) : loadImage(defaultCover),
    loadImage("/wisteria/gamepad.webp"),
  ]);
  const canvas=document.createElement("canvas");
  canvas.width=1080;
  canvas.height=1350;
  const ctx=canvas.getContext("2d");
  if (!ctx) throw Error("无法绘制海报");
  const font=getComputedStyle(document.documentElement).getPropertyValue("--sans").trim() || "sans-serif";
  ctx.textBaseline="middle";
  const sparkle=(x:number,y:number,r:number,color:string)=>{
    ctx.save();
    ctx.translate(x,y);
    ctx.fillStyle=color;
    ctx.beginPath();
    ctx.moveTo(0,-r);
    for (let i=0;i<4;i++) {
      ctx.quadraticCurveTo(0,0,r,0);
      ctx.rotate(Math.PI/2);
    }
    ctx.fill();
    ctx.restore();
  };

  ctx.fillStyle="#eee4fc";
  ctx.fillRect(0,0,1080,608);
  if (cover) {
    const scale=Math.max(1080/cover.width,608/cover.height);
    const w=cover.width*scale,h=cover.height*scale;
    ctx.drawImage(cover,(1080-w)/2,(608-h)/2,w,h);
  } else if (pad) ctx.drawImage(pad,310,70,460,460);

  const paper=ctx.createLinearGradient(60,608,1080,1350);
  paper.addColorStop(0,"#fffdfd");
  paper.addColorStop(.68,"#f8f3ff");
  paper.addColorStop(1,"#fff3fc");
  ctx.fillStyle=paper;
  ctx.beginPath();
  ctx.moveTo(0,588);
  ctx.bezierCurveTo(360,636,735,565,1080,598);
  ctx.lineTo(1080,950);
  ctx.lineTo(0,950);
  ctx.fill();
  sparkle(966,704,52,"#7750b339");
  sparkle(900,731,24,"#f19fbe");
  sparkle(1016,646,19,"#e4bd68");
  ctx.fillStyle="#38214f";
  ctx.font="700 76px "+font;
  if (ctx.measureText(game.title).width>818) ctx.font="700 58px "+font;
  ctx.fillText(lines(ctx,game.title,818,1)[0],58,game.author_nickname?685:700);
  if (game.author_nickname) {
    ctx.font="500 36px "+font;
    ctx.fillStyle="#7750b3";
    ctx.fillText(lines(ctx,"投稿人  ·  "+game.author_nickname,900,1)[0],63,759);
  }
  ctx.font="400 46px "+font;
  ctx.fillStyle="#57456b";
  const description=game.description.trim() || "点击开始，体验这款小游戏。";
  lines(ctx,description,958,2).forEach((row,i)=>ctx.fillText(row,61,(game.author_nickname?821:790)+66*i));

  const ribbon=ctx.createLinearGradient(0,954,1080,1350);
  ribbon.addColorStop(0,"#7750b3");
  ribbon.addColorStop(1,"#a35d9f");
  ctx.fillStyle=ribbon;
  ctx.fillRect(0,949,1080,401);
  ctx.fillStyle="#ffffff14";
  for (const [x,y,r] of [[204,1566,346],[963,1469,476]]) {
    ctx.beginPath();
    ctx.arc(x,y,r,0,2*Math.PI);
    ctx.fill();
  }
  sparkle(568,1044,34,"#f7d39d");
  sparkle(604,1091,17,"#fff7f5");
  sparkle(46,1293,23,"#eccaff");
  sparkle(490,1309,13,"#ffd4ec");
  if (pad) ctx.drawImage(pad,52,999,130,130);
  ctx.fillStyle="#fff6fe";
  ctx.font="600 44px "+font;
  ctx.fillText("花咲浓 · 小游戏",pad?195:66,1067,373);
  ctx.fillStyle="white";
  ctx.font="700 82px "+font;
  ctx.fillText(local?"本机试玩":"扫码开玩",66,1189,375);
  ctx.strokeStyle="#ffe2af";
  ctx.lineWidth=9;
  ctx.lineCap="round";
  ctx.lineJoin="round";
  ctx.beginPath();
  ctx.moveTo(441,1194);
  ctx.quadraticCurveTo(501,1236,608,1161);
  ctx.moveTo(551,1159);
  ctx.lineTo(609,1160);
  ctx.lineTo(585,1217);
  ctx.stroke();
  ctx.font="500 38px "+font;
  ctx.fillText(new URL(url).host,71,1280,548);
  drawCode(ctx,url);
  return new Promise<Blob>((resolve,reject)=>{
    canvas.toBlob(blob=>blob?resolve(blob):reject(Error("无法导出海报")),"image/png");
  });
}
