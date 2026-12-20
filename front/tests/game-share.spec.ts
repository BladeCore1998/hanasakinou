import { expect, test, type Page } from "@playwright/test";
import type jsQR from "jsqr";
import type { Game } from "../services/games";

const game={
  id:"123456789abcdef0123456789abcdef0",version:"a".repeat(32),version_number:3,
  title:"星空 & 花海",description:"一起来收集花瓣，点亮舞台！",author_nickname:"小花浓",
  created:1,reason:"",state:"approved",live:true,cover_url:"/spring.webp",
};

async function openShare(page:Page,details:Partial<Game>={}) {
  await page.route("**/api/v1/games?page=1",route=>route.fulfill({json:{
    page:1,total:1,size:9,items:[{...game,...details}],
  }}));
  await page.goto("/games?review=1&source=test");
  await page.getByRole("button",{name:"分享",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"分享游戏"});
  return dialog;
}

test("海报压缩后仍可扫码，与 QQ 和复制链接一致，支持下载、放大和关闭",async({page,context,baseURL},info)=>{
  await page.setViewportSize({width:375,height:812});
  await context.grantPermissions(["clipboard-read","clipboard-write"]);
  const dialog=await openShare(page);
  const url=baseURL+"/games?game="+game.id;
  await page.addScriptTag({path:"node_modules/jsqr/dist/jsQR.js"});
  const decoded=await dialog.getByRole("img").evaluate(async node=>{
    const image=node as HTMLImageElement;
    await image.decode();
    const canvas=document.createElement("canvas");
    canvas.width=image.naturalWidth/2;
    canvas.height=image.naturalHeight/2;
    const ctx=canvas.getContext("2d")!;
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const compressed=new Image();
    compressed.src=canvas.toDataURL("image/jpeg",.7);
    await compressed.decode();
    ctx.drawImage(compressed,0,0);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
    const qr=(window as Window & typeof globalThis & {jsQR:typeof jsQR}).jsQR;
    return {width:image.naturalWidth,height:image.naturalHeight,url:qr(pixels.data,pixels.width,pixels.height)?.data};
  });
  expect(decoded).toEqual({width:1080,height:1350,url});
  await page.screenshot({path:info.outputPath("share.png")});
  await dialog.getByRole("button",{name:"复制链接"}).click();
  await expect(dialog).toContainText("已复制");
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(url);
  const qq=new URL((await dialog.getByRole("link",{name:"QQ"}).getAttribute("href"))!);
  expect(qq.origin+qq.pathname).toEqual("https://connect.qq.com/widget/shareqq/index.html");
  expect(Object.fromEntries(qq.searchParams)).toMatchObject({
    url,title:game.title,summary:game.description,pics:baseURL+game.cover_url,
  });
  const download=page.waitForEvent("download");
  await dialog.getByText("保存海报").click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
  await dialog.getByRole("button",{name:"放大海报"}).click();
  await page.keyboard.press("Escape");
  await expect(dialog.getByText("复制链接")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button",{name:"分享",exact:true})).toBeFocused();
});

test("系统分享优先转发图片，链接和取消分享不丢失当前游戏",async({page,baseURL})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"canShare",{value:({files}:ShareData)=>!!files?.length});
    Object.defineProperty(navigator,"share",{value:async({files,url}:ShareData)=>{
      document.body.dataset.shared=files?.[0]?.type ?? url;
      if (url) throw new DOMException("取消","AbortError");
    }});
  });
  await page.setViewportSize({width:320,height:650});
  const dialog=await openShare(page,{title:"开花🌸".repeat(15),description:"游戏简介".repeat(120),cover_url:null});
  await expect(dialog.getByRole("img")).toBeVisible();
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await dialog.getByText("微信",{exact:true}).click();
  await expect(page.locator("body")).toHaveAttribute("data-shared","image/png");
  await dialog.getByText("更多",{exact:true}).click();
  await expect(page.locator("body")).toHaveAttribute("data-shared",baseURL+"/games?game="+game.id);
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText("失败");
});

test("封面损坏、无法直接分享或写剪贴板时仍可保存海报并手动复制",async({page,baseURL},info)=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"share",{value:undefined});
    Object.defineProperty(navigator,"clipboard",{value:undefined});
  });
  await page.route("**/missing.webp",route=>route.abort());
  await page.setViewportSize({width:740,height:360});
  const dialog=await openShare(page,{cover_url:"/missing.webp",description:"",author_nickname:null});
  await expect(dialog.getByRole("img")).toBeVisible();
  await dialog.getByText("微信",{exact:true}).click();
  await expect(dialog).toContainText("微信聊天");
  await page.screenshot({path:info.outputPath("landscape.png")});
  await dialog.getByRole("button",{name:"复制链接"}).click();
  await expect(dialog.getByLabel("作品固定链接")).toHaveValue(baseURL+"/games?game="+game.id);
  await expect(dialog.getByRole("link",{name:"保存海报"})).toHaveAttribute("href",/^blob:/);
});

test("图片导出失败时仍能通过系统转发固定链接",async({page,baseURL})=>{
  await page.addInitScript(()=>{
    HTMLCanvasElement.prototype.toBlob=callback=>callback(null);
    Object.defineProperty(navigator,"share",{value:async({url}:ShareData)=>{
      document.body.dataset.shared=url;
    }});
  });
  const dialog=await openShare(page);
  await expect(dialog).toContainText("海报生成失败");
  await dialog.getByRole("button",{name:"微信"}).click();
  await expect(page.locator("body")).toHaveAttribute("data-shared",baseURL+"/games?game="+game.id);
});
