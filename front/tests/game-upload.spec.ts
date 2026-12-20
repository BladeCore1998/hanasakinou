import { test, expect } from "@playwright/test";
import {ZipWriter, Uint8ArrayWriter, TextReader} from "@zip.js/zip.js";
import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

test("下架申请完成前切到投稿审核，空列表刷新后仍能显示",async({page})=>{
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const live={id:"1",version:"1",version_number:1,title:"切换测试",description:"",reason:"",state:"approved",
    created:1,live:true,author_nickname:null,cover_url:null};
  await page.route("**/api/v1/me",route=>route.fulfill({json:{
    username:"editor",nickname:"花",admin:true,email:null,avatar_url:null
  }}));
  let finish!:()=>void;
  const submitted=new Promise<void>(resolve=>{finish=resolve;});
  await page.route("**/api/v1/games**",async route=>{
    const request=route.request();
    if(request.method()==="POST") {
      await submitted;
      return route.fulfill({json:live});
    }
    const items=request.url().includes("review=true")?[]:[live];
    await route.fulfill({json:{total:items.length,size:9,page:1,items}});
  });
  await page.goto("/games");
  const empty=page.getByText("暂无待审核的投稿");
  await button("投稿审核").click();
  await expect(empty).toBeVisible();
  await button("我的投稿").click();
  page.once("dialog",d=>d.accept("测试"));
  await button("申请下架").click();
  const revisit=page.waitForResponse("**/games/versions?*review=true");
  await button("投稿审核").click();
  await revisit;
  await expect(empty).toBeVisible();
  const refreshed=page.waitForResponse("**/games/versions?*review=true");
  finish();
  await refreshed;
  await expect(page.getByRole("status")).toContainText("已提交下架申请");
  await expect(empty).toBeVisible();
});

test("小游戏分页、切换分类和删除末页最后一条投稿",async({page})=>{
  await page.setViewportSize({width:375,height:800});
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const games=Array.from({length:10},(_,i)=>({
    id:String(i),version:String(i),version_number:1,title:"游戏"+i,description:"",reason:"",state:"approved",
    created:1,live:true,author_nickname:null,cover_url:null
  }));
  const mine=games.map(game=>({...game,live:false,state:"pending"}));
  await page.route("**/api/v1/me",route=>route.fulfill({json:{
    username:"author",nickname:"作者",admin:false,email:null,avatar_url:null
  }}));
  await page.route("**/api/v1/games**",route=>{
    const url=new URL(route.request().url());
    if (route.request().method()==="DELETE") {
      expect(url.pathname+url.search).toBe("/api/v1/games/versions/9?state=pending");
      mine.pop();
      return route.fulfill({json:{deleted:true}});
    }
    const items=url.pathname.endsWith("/versions")?mine:url.searchParams.get("sort")==="popular"?[...games].reverse():games;
    const current=Math.min(Number(url.searchParams.get("page")),Math.ceil(items.length/9));
    return route.fulfill({json:{total:items.length,size:9,page:current,items:items.slice((current-1)*9,current*9)}});
  });
  await page.goto("/games");
  await expect(page.getByRole("article")).toHaveCount(9);
  await expect(button("上一页")).toBeDisabled();
  await button("下一页").click();
  await expect(page.getByRole("article")).toContainText("游戏9");
  await expect(button("下一页")).toBeDisabled();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(375);
  await expect(button("最新")).toHaveAttribute("aria-pressed","true");
  await button("最热门").click();
  await expect(button("第 1 页")).toHaveAttribute("aria-current","page");
  await expect(page.getByRole("article").first()).toContainText("游戏9");
  await button("最新").click();
  await expect(page.getByRole("article").first()).toContainText("游戏0");
  await button("我的投稿").click();
  await expect(button("第 1 页")).toHaveAttribute("aria-current","page");
  await button("第 2 页").click();
  await expect(page.getByRole("article")).toContainText("游戏9");
  page.once("dialog",d=>d.accept());
  await button("删除投稿").click();
  await expect(page.getByRole("article")).toHaveCount(9);
  await expect(page.getByRole("group",{name:"分页"})).toHaveText("共 9 个");
});

test("缺少游戏封面时展示默认插画，选择和移除自定义封面会更新预览", async ({page})=>{
  const fallback="/wisteria/game-cover.webp";
  const game={id:"a",version:"1",version_number:1,title:"星星",description:"",reason:"",state:"approved",
    created:1,live:true,author_nickname:null,cover_url:null};
  await page.route("**/api/v1/me",route=>route.fulfill({json:{
    username:"artist",nickname:"画师",admin:false,email:null,avatar_url:null
  }}));
  await page.route("**/api/v1/games?page=1",route=>route.fulfill({json:{page:1,size:9,total:2,items:[
    game,{...game,id:"b",version:"2",title:"春日",cover_url:"/spring.webp"}
  ]}}));
  await page.goto("/games");
  const cover=page.getByAltText("星星封面");
  await expect(cover).toHaveAttribute("src",fallback);
  await expect.poll(()=>cover.evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByAltText("春日封面")).toHaveAttribute("src","/spring.webp");
  await page.getByRole("button",{name:"投稿游戏"}).click();
  const preview=page.getByAltText("默认封面预览");
  await expect(preview).toHaveAttribute("src",fallback);
  await page.getByLabel("游戏封面").setInputFiles("public/spring.webp");
  await expect(page.getByAltText("封面预览",{exact:true})).toHaveAttribute("src",/^data:image/);
  await page.getByRole("button",{name:"移除",exact:true}).click();
  await expect(preview).toHaveAttribute("src",fallback);
});

test("HTML 草稿、预览、审核、SDK 记分和成就、ZIP 更新与下架",async({page,browser},info)=>{
  test.setTimeout(60000);
  page.setDefaultTimeout(10000);
  await page.goto("/account");
  await page.locator("#identity").fill("editor");
  await page.locator("#password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button",{name:"登录",exact:true}).click();
  await expect(page.getByText("退出登录")).toBeVisible();
  await page.goto("/games");
  const game=page.frameLocator(".gh-player iframe");
  const title="花灯小测验";
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const card=page.locator(".gh-card").filter({hasText:title});
  const html=`<!doctype html><meta charset="utf-8"><script src="./hana-sdk.js"></script>
    <button onclick="play()">回答</button><button onclick="unlock()">点灯</button>
    <p>已加载</p><output></output>
    <script>
    (async()=>{
      let isolated=false;
      try { localStorage.getItem("test") } catch { isolated=true }
      if (isolated && self.origin==="null") {
        const progress=await HanaGame.loadProgress();
        await HanaGame.saveProgress({visits:(progress?.visits ?? 0)+1});
        document.body.dataset.visits=(await HanaGame.loadProgress()).visits;
        document.body.dataset.earned=(await HanaGame.achievements()).entries.length;
      }
    })();
    async function unlock(){
      const output=document.querySelector("output");
      try {
        const result=await HanaGame.unlockAchievement("lantern","初次点灯","成功点亮一盏花灯");
        const {entries}=await HanaGame.achievements();
        output.textContent=(result.newlyUnlocked?"首次":"已有")+entries.length+"项："+entries[0].title;
      } catch(e){output.textContent=e.message}
    }
    async function play(){
      try{await HanaGame.submitScore(86,"score","花灯");
      const board=await HanaGame.rankings();
      const photos=await HanaGame.rankings("score",{avatars:true});
      if ("avatar" in board.mine || "avatarShared" in photos) throw Error("榜单字段错误");
      if (!photos.mine.avatar.startsWith("data:image/webp;base64,") || photos.entries[0].avatar!==photos.mine.avatar)
        throw Error("未收到可在沙箱显示的头像");
      document.querySelector("p").textContent=board.mine.name+board.mine.value}
      catch(e){document.querySelector("p").textContent=e.message}
    }</script>`;
  await button("投稿游戏").click();
  const writes:string[]=[];
  page.on("request",request=>{
    if (request.method()!=="GET" && request.url().includes("/api/v1/games")) writes.push(request.url());
  });
  await expect(button("本地试玩")).toBeDisabled();
  await page.getByLabel("HTML 或 ZIP").setInputFiles({name:"测验.html",mimeType:"text/html",buffer:Buffer.from(html)});
  await button("本地试玩").click();
  await expect(game.locator("body")).toHaveAttribute("data-visits","1");
  await expect(game.locator("body")).toHaveAttribute("data-earned","0");
  await game.getByText("点灯").click();
  await expect(game.locator("output")).toContainText("已发布的游戏");
  await game.getByText("回答").click();
  await expect(game.locator("p")).toContainText("已发布的游戏");
  await button("重新加载游戏").click();
  await expect(game.getByText("已加载")).toBeVisible();
  await button("返回投稿").click();
  expect(writes).toEqual([]);
  await page.getByLabel("游戏名称").fill(title);
  await page.getByRole("checkbox").check();
  await button("上传并保存草稿").click();
  await card.getByText("预览").click();
  await expect(game.locator("body")).toHaveAttribute("data-visits","1");
  await expect(game.locator("body")).toHaveAttribute("data-earned","0");
  await game.getByText("点灯").click();
  await expect(game.locator("output")).toContainText("已发布的游戏");
  await game.getByText("回答").click();
  await expect(game.locator("p")).toContainText("已发布的游戏");
  await page.getByText("大厅",{exact:true}).click();
  await button("我的投稿").click();
  await card.getByRole("button",{name:"提交审核",exact:true}).click();
  await expect(page.getByRole("status")).toContainText("已提交审核");
  await button("投稿审核").click();
  await card.getByText("通过并发布").click();
  await expect(card).toHaveCount(0);
  await button("全部游戏").click();
  await expect(card).toContainText("0 次游玩");
  expect(writes.filter(url=>url.endsWith("/plays"))).toHaveLength(0);
  await card.getByRole("button",{name:"点赞，已有 0 个赞"}).click();
  await expect(card.getByRole("button",{name:"取消点赞，已有 1 个赞"})).toHaveAttribute("aria-pressed","true");
  await page.route("**/play/**/live/index.html",route=>route.abort(),{times:1});
  await card.getByText("开始游戏").click();
  await expect(page.locator(".gh-stage").getByRole("alert")).toContainText("游戏加载失败");
  expect(writes.filter(url=>url.endsWith("/plays"))).toHaveLength(0);
  await button("重新加载游戏").click();
  await expect(game.locator("body")).toHaveAttribute("data-visits","1");
  await expect(page.locator(".gh-plays")).toHaveText("1 次游玩");
  await button("取消点赞，已有 1 个赞").click();
  await expect(button("点赞，已有 0 个赞")).toBeEnabled();
  await expect(game.locator("body")).toHaveAttribute("data-visits","1");
  await button("我的成就").click();
  await expect(page.getByRole("dialog")).toContainText("还没有解锁成就");
  await button("关闭").click();
  await game.getByRole("button",{name:"点灯"}).click();
  await expect(game.locator("output")).toHaveText("首次1项：初次点灯");
  await expect(page.getByRole("status")).toContainText("初次点灯");
  await button("重新加载游戏").click();
  await expect(game.locator("body")).toHaveAttribute("data-visits","2");
  await expect(page.locator(".gh-plays")).toHaveText("2 次游玩");
  await expect(game.locator("body")).toHaveAttribute("data-earned","1");
  await game.getByRole("button",{name:"点灯"}).click();
  await expect(game.locator("output")).toHaveText("已有1项：初次点灯");
  await expect(page.getByText("初次点灯")).toHaveCount(0);
  await button("我的成就").click();
  const achievement=page.getByRole("dialog").getByRole("listitem");
  await expect(achievement).toHaveCount(1);
  await expect(achievement).toContainText("初次点灯");
  await expect(achievement).toContainText("成功点亮一盏花灯");
  await expect(achievement.locator("time")).toBeVisible();
  await button("关闭").click();
  // A fresh browser has no local save. Signing in should restore only the account's unlocks.
  const visitor=await browser.newPage({viewport:{width:375,height:800}});
  await visitor.goto(page.url());
  const second=visitor.frameLocator(".gh-player iframe");
  await expect(second.locator("body")).toHaveAttribute("data-earned","0");
  await expect(visitor.locator(".gh-plays")).toHaveText("3 次游玩");
  await second.getByRole("button",{name:"点灯"}).click();
  await expect(second.locator("output")).toContainText("请登录");
  await visitor.getByRole("button",{name:"登录后点赞，已有 0 个赞"}).click();
  const login=visitor.getByRole("dialog");
  await login.locator("#identity").fill("editor");
  await login.locator("#password").fill(process.env.E2E_PASSWORD!);
  await login.getByRole("button",{name:"登录",exact:true}).click();
  await expect(second.locator("body")).toHaveAttribute("data-earned","1");
  await expect(second.locator("body")).toHaveAttribute("data-visits","1");
  await expect(visitor.locator(".gh-plays")).toHaveText("3 次游玩");
  await visitor.getByRole("button",{name:"点赞，已有 0 个赞"}).click();
  await expect(visitor.getByRole("button",{name:"取消点赞，已有 1 个赞"})).toBeEnabled();
  await visitor.getByRole("button",{name:"我的成就"}).click();
  await expect(visitor.getByRole("listitem")).toContainText("初次点灯");
  await expect.poll(()=>visitor.evaluate(()=>document.documentElement.scrollWidth)).toBe(375);
  await visitor.screenshot({path:info.outputPath("achievements-mobile.png")});
  await visitor.close();
  await game.getByText("回答").click();
  await expect(game.getByText("花灯86")).toBeVisible();
  await button("社区排行榜").click();
  await expect(page.getByText("我的最佳", {exact:false})).toContainText("86");
  await expect(page.getByRole("dialog").locator("ol img")).toHaveAttribute("src",/\/xiaohuanong\//);
  await button("关闭").click();
  await page.getByText("大厅",{exact:true}).click();
  await expect(card).toContainText("3 次游玩");
  await expect(card.getByRole("button",{name:"取消点赞，已有 1 个赞"})).toBeEnabled();
  await page.screenshot({path:info.outputPath("game-activity.png"),fullPage:true});
  await button("我的投稿").click();
  await card.getByRole("button",{name:"上传新版",exact:true}).click();
  const zip=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});
  await zip.add("index.html",new TextReader('<script src="js/play.js"></script>'));
  await zip.add("js/play.js",new TextReader("document.write('ZIP OK')"));
  await page.getByLabel("HTML 或 ZIP").setInputFiles({name:"game.zip",mimeType:"application/zip",buffer:Buffer.from(await zip.close())});
  await page.getByRole("checkbox").check();
  writes.length=0;
  await button("本地试玩").click();
  await expect(game.getByText("ZIP OK")).toBeVisible();
  await button("返回投稿").click();
  await expect(page.getByLabel("游戏名称")).toHaveValue(title);
  await expect(page.getByRole("checkbox")).toBeChecked();
  expect(writes).toEqual([]);
  await button("上传并保存草稿").click();
  await expect(page.getByRole("status")).toContainText("草稿已保存",{timeout:15000});
  await card.getByText("预览").click({timeout:15000});
  await expect(game.getByText("ZIP OK")).toBeVisible();
  await page.getByText("大厅",{exact:true}).click();
  await button("上架管理").click();
  page.once("dialog",dialog=>void dialog.accept());
  await card.getByText("下架").click();
  await expect(card.getByText("重新上线")).toBeVisible();
});

test("手机端本地试玩目录，加载相对路径模块和数据，提示缺失文件与脚本错误",async({page},info)=>{
  await page.setViewportSize({width:375,height:720});
  await page.goto("/account");
  await page.locator("#identity").fill("editor");
  await page.locator("#password").fill(process.env.E2E_PASSWORD!);
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await button("登录").click();
  await expect(page.getByText("退出登录")).toBeVisible();
  await page.goto("/games");
  await button("投稿游戏").click();
  const folder=info.outputPath("folder");
  await mkdir(join(folder,"js"),{recursive:true});
  await writeFile(join(folder,"index.html"),`<!doctype html><meta charset="utf-8">
    <script type="module" src="./js/main.mjs"></script><button>开始</button>`);
  await writeFile(join(folder,"js","main.mjs"),`
    import {level} from "./level.js";
    const response=await fetch("./关卡.json?v=1");
    const data=await response.json();
    const label=await new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();
      xhr.open("GET","./label.txt");
      xhr.onload=()=>resolve(xhr.responseText);
      xhr.onerror=reject;
      xhr.send();
    });
    const button=document.querySelector("button");
    button.textContent=level+label+data.name;
    button.onclick=()=>{throw Error("关卡加载失败")};
    await fetch("./missing.png").catch(()=>{});
  `);
  await writeFile(join(folder,"js","level.js"),'export const level="第一";');
  await writeFile(join(folder,"label.txt"),"关");
  await writeFile(join(folder,"关卡.json"),'{"name":"花园"}');
  await page.getByLabel("游戏目录").setInputFiles(folder);
  const requests:string[]=[];
  page.on("request",request=>{
    const url=new URL(request.url());
    if (url.pathname.startsWith("/play/")) requests.push(request.method()+" "+url.pathname);
  });
  await button("本地试玩").click();
  const game=page.frameLocator(".gh-player iframe");
  await expect(game.getByText("第一关花园")).toBeVisible();
  const dialog=page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("missing.png");
  await game.getByText("第一关花园").click();
  await expect(dialog.getByRole("alert")).toContainText("关卡加载失败");
  expect(requests).toEqual([expect.stringMatching(/^GET \/play\/local\/[a-f0-9]{32}\/index\.html$/)]);
  await button("返回投稿").click();
  await expect(button("本地试玩")).toBeEnabled();
  // The same module graph must load from the hosted draft with an opaque origin.
  await page.getByLabel("游戏名称").fill("多文件草稿");
  await page.getByRole("checkbox").check();
  await button("上传并保存草稿").click();
  await page.getByRole("article").filter({hasText:"多文件草稿"}).getByText("预览").click();
  await expect(game.getByText("第一关花园")).toBeVisible();
});

test("封面与作者昵称随游戏展示，修改资料后重新审核上架", async ({page}, info) => {
  test.setTimeout(60000);
  page.setDefaultTimeout(8000);
  const button = (name:string) => page.getByRole("button", {name, exact:true});
  const card = (name:string) => page.getByRole("article").filter({
    has:page.getByRole("heading", {name, exact:true})
  });
  const title = "小镇寻宝", renamed = "小镇寻宝记";
  await page.goto("/account");
  await page.locator("#identity").fill("editor");
  await page.locator("#password").fill(process.env.E2E_PASSWORD!);
  await button("登录").click();
  await expect(page.getByText("退出登录")).toBeVisible();
  const nickname = await page.locator("#nickname").inputValue();
  await page.goto("/games");
  await button("投稿游戏").click();
  await page.getByLabel("游戏名称").fill(title);
  await page.getByLabel("游戏封面").setInputFiles("public/spring.webp");
  await expect(page.getByAltText("封面预览")).toBeVisible();
  await page.getByLabel("HTML 或 ZIP").setInputFiles({
    name:"town.html",mimeType:"text/html",buffer:Buffer.from("<p>Treasure</p>")
  });
  await page.getByRole("checkbox").check();
  await button("上传并保存草稿").click();
  await expect(card(title)).toContainText(nickname);
  await expect(card(title)).toContainText("社区作品 · V1");
  await card(title).getByText("提交审核").click();
  await expect(page.getByRole("status")).toContainText("已提交审核");
  await button("投稿审核").click();
  await expect(card(title)).toContainText(nickname);
  await card(title).getByText("通过并发布").click();
  await expect(card(title)).toHaveCount(0);
  await button("我的投稿").click();
  await card(title).getByText("编辑资料").click();
  await expect(page.getByAltText("封面预览")).toBeVisible();
  await page.getByLabel("游戏名称").fill(renamed);
  await page.getByLabel("简介和玩法").fill("点击宝箱，收集钥匙。");
  await page.setViewportSize({width:375,height:800});
  await expect(page.getByLabel("HTML 或 ZIP")).toHaveCount(0);
  await page.screenshot({path:info.outputPath("edit-mobile.png"),fullPage:true});
  await button("保存并提交审核").click();
  await expect(card(renamed)).toContainText("待审核");
  await expect(card(renamed)).toContainText("社区作品 · V2");
  await button("全部游戏").click();
  await expect(card(title)).toBeVisible();
  await expect(card(renamed)).toHaveCount(0);
  await button("投稿审核").click();
  await expect(card(title)).toHaveCount(0);
  await card(renamed).getByText("通过并发布").click();
  await expect(card(renamed)).toHaveCount(0);
  await button("上架管理").click();
  await expect(card(renamed)).toContainText("已上线");
  await expect(card(title)).toHaveCount(0);
  await expect(card(renamed).getByText("预览 V1")).toBeHidden();
  await card(renamed).getByText("历史版本（1）").click();
  await expect(card(renamed).getByText("预览 V1")).toHaveAttribute("href",/^\/games\?preview=/);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(375);
  await page.screenshot({path:info.outputPath("game-history.png"),fullPage:true});
  page.once("dialog",dialog=>dialog.accept());
  await card(renamed).getByText("切换到 V1").click();
  await expect(card(title)).toContainText("已上线");
  await expect(card(renamed)).toHaveCount(0);
  await card(title).getByText("历史版本（1）").click();
  page.once("dialog",dialog=>dialog.accept());
  await card(title).getByText("切换到 V2").click();
  await expect(card(renamed)).toContainText("已上线");
  await button("全部游戏").click();
  await expect(card(title)).toHaveCount(0);
  await expect(card(renamed)).toContainText(nickname);
  await expect(card(renamed)).toContainText("点击宝箱，收集钥匙。");
  await page.setViewportSize({width:1280,height:840});
  await expect.poll(() => card(renamed).locator("img").evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await page.screenshot({path:info.outputPath("published.png"),fullPage:true});
  await card(renamed).getByText("开始游戏").click();
  await expect(page.frameLocator(".gh-player iframe").getByText("Treasure")).toBeVisible();
});

test("游戏加载显示已读大小、总大小与百分比，失败后可重新加载",async({page},info)=>{
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await page.goto("/account");
  await page.locator("#identity").fill("editor");
  await page.locator("#password").fill(process.env.E2E_PASSWORD!);
  await button("登录").click();
  await expect(page.getByText("退出登录")).toBeVisible();
  await page.goto("/games");
  await button("投稿游戏").click();
  const folder=info.outputPath("game");
  await mkdir(folder,{recursive:true});
  const html='<link rel="stylesheet" href="game.css?v=1"><script src="start.js"></script>';
  await writeFile(join(folder,"index.html"),html.padEnd(400_000));
  await writeFile(join(folder,"game.css")," ".repeat(800_000));
  await writeFile(join(folder,"start.js"),"document.write('Ready')".padEnd(800_000));
  await page.getByLabel("游戏目录").setInputFiles(folder);
  await page.getByLabel("游戏名称").fill("星光花园");
  await page.getByRole("checkbox").check();
  await button("上传并保存草稿").click();

  let release!:()=>void;
  const blocked=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**/play/**/start.js",async route=>{
    await blocked;
    await route.continue();
  });
  await page.getByRole("article").filter({hasText:"星光花园"}).getByText("预览").click();
  const bar=page.getByRole("progressbar",{name:"游戏加载进度"});
  await expect(bar).toHaveAttribute("aria-valuenow","60");
  await expect(page.getByText("1.20 MB / 2.00 MB")).toBeVisible();
  await expect(page.getByText("60%")).toBeVisible();
  await expect(page.locator(".gh-stage iframe")).toBeHidden();
  await expect.poll(()=>bar.evaluate(track=>{
    const style=getComputedStyle(track);
    const inner=track.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
    const width=track.firstElementChild!.getBoundingClientRect().width;
    return Math.round(100*width/inner);
  })).toBe(60);
  for (const width of [1280,375]) {
    await page.setViewportSize({width,height:800});
    await page.evaluate(()=>window.scrollTo(0,0));
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({path:info.outputPath("loading-"+width+".png")});
  }
  release();
  await expect(bar).toHaveAttribute("aria-valuenow","100");
  await expect(bar).toBeHidden();
  const game=page.frameLocator(".gh-player iframe");
  await expect(game.getByText("Ready")).toBeVisible();
  await page.route("**/play/**/index.html",route=>route.abort(),{times:1});
  await button("重新加载游戏").click();
  await expect(page.locator(".gh-stage").getByRole("alert")).toContainText("游戏加载失败");
  await button("重新加载游戏").click();
  await expect(game.getByText("Ready")).toBeVisible();
});
