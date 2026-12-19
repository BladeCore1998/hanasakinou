import { test, expect } from "@playwright/test";
import {ZipWriter, Uint8ArrayWriter, TextReader} from "@zip.js/zip.js";
import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

test("缺少游戏封面时展示默认插画，选择和移除自定义封面会更新预览", async ({page})=>{
  const fallback="/wisteria/game-cover.webp";
  const game={id:"a",version:"1",title:"星星",description:"",reason:"",state:"approved",
    created:1,live:true,author_nickname:null,cover_url:null};
  await page.route("**/api/v1/me",route=>route.fulfill({json:{
    username:"artist",nickname:"画师",admin:false,email:null,avatar_url:null
  }}));
  await page.route("**/api/v1/games",route=>route.fulfill({json:[
    game,{...game,id:"b",version:"2",title:"春日",cover_url:"/spring.webp"}
  ]}));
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

test("HTML 草稿、预览、审核、SDK 记分、ZIP 更新与下架",async({page})=>{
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
    <button onclick="play()">回答</button><p>已加载</p>
    <script>
    (async()=>{
      let isolated=false;
      try { localStorage.getItem("test") } catch { isolated=true }
      if (isolated && self.origin==="null") {
        const progress=await HanaGame.loadProgress();
        await HanaGame.saveProgress({visits:(progress?.visits ?? 0)+1});
        document.body.dataset.visits=(await HanaGame.loadProgress()).visits;
      }
    })();
    async function play(){
      try{await HanaGame.submitScore(86,"score","花灯");
      const board=await HanaGame.rankings();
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
  await game.getByText("回答").click();
  await expect(game.getByText(/已发布的游戏/)).toBeVisible();
  await button("重新加载游戏").click();
  await expect(game.getByText("已加载")).toBeVisible();
  await button("返回投稿").click();
  expect(writes).toEqual([]);
  await page.getByLabel("游戏名称").fill(title);
  await page.getByRole("checkbox").check();
  await button("上传并保存草稿").click();
  await card.getByText("预览").click();
  await expect(game.locator("body")).toHaveAttribute("data-visits","1");
  await game.getByText("回答").click();
  await expect(game.getByText(/已发布的游戏/)).toBeVisible();
  await page.getByText("大厅",{exact:true}).click();
  await button("我的投稿").click();
  await card.getByRole("button",{name:"提交审核",exact:true}).click();
  await expect(page.getByRole("status")).toContainText("已提交审核");
  await button("投稿审核").click();
  await card.getByText("通过并发布").click();
  await card.getByText("开始游戏").click();
  await expect(game.locator("body")).toHaveAttribute("data-visits","1");
  await button("重新加载游戏").click();
  await expect(game.locator("body")).toHaveAttribute("data-visits","2");
  await game.getByText("回答").click();
  await expect(game.getByText("花灯86")).toBeVisible();
  await button("社区排行榜").click();
  await expect(page.getByText("我的最佳", {exact:false})).toContainText("86");
  await button("关闭").click();
  await page.getByText("大厅",{exact:true}).click();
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
  await button("投稿审核").click();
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
  await card(title).getByText("提交审核").click();
  await expect(page.getByRole("status")).toContainText("已提交审核");
  await button("投稿审核").click();
  await expect(card(title)).toContainText(nickname);
  await card(title).getByText("通过并发布").click();
  await expect(card(title).getByText("开始游戏")).toBeVisible();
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
  await button("全部游戏").click();
  await expect(card(title)).toBeVisible();
  await expect(card(renamed)).toHaveCount(0);
  await button("投稿审核").click();
  await card(renamed).getByText("通过并发布").click();
  await expect(card(renamed).getByText("开始游戏")).toBeVisible();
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
