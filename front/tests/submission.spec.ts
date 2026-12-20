import { expect, test, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, unlinkSync } from "node:fs";

function button(page: Page, name: string) {
  return page.getByRole("button", {name, exact:true});
}

test.beforeEach(async ({page}) => {
  await page.goto("/account");
  await page.locator("#identity").fill("editor");
  await page.locator("#password").fill(process.env.E2E_PASSWORD!);
  await button(page,"登录").click();
  await expect(page.getByText("退出登录")).toBeVisible();
  await page.goto("/games");
});

async function start(page: Page, title: string, buffer: Buffer) {
  await button(page,"投稿游戏").click();
  await page.getByLabel("游戏名称").fill(title);
  await page.getByLabel("HTML 或 ZIP").setInputFiles({name:"test.html", mimeType:"text/html", buffer});
  await page.getByRole("checkbox").check();
  await button(page,"上传并保存草稿").click();
}

test("网关返回 413 后从原位置缩小分块，后续分块沿用新大小", async ({page}) => {
  const limit=1024*1024;
  const attempts:number[][]=[];
  await page.route("**/files/0?offset=*", route=>{
    const request=route.request();
    const offset=Number(new URL(request.url()).searchParams.get("offset"));
    const size=request.postDataBuffer()!.length;
    attempts.push([offset,size]);
    if (size>limit) return route.fulfill({status:413,contentType:"text/html",body:"Request Entity Too Large"});
    return route.continue();
  });
  await start(page,"分块自动调整",Buffer.alloc(2*limit+123,65));
  await expect(page.getByRole("status")).toContainText("草稿已保存",{timeout:15000});
  expect(attempts).toEqual([[0,2*limit+123],[0,limit],[limit,limit],[2*limit,123]]);
});

test("最小分块仍被网关拒绝时停止重试并提示检查上传限制", async ({page}) => {
  const sizes:number[]=[];
  await page.route("**/files/0?offset=*",route=>{
    sizes.push(route.request().postDataBuffer()!.length);
    return route.fulfill({status:413,body:""});
  });
  await start(page,"网关限制过小",Buffer.alloc(40*1024,65));
  await expect(page.getByRole("status")).toContainText("服务器上传限制");
  expect(sizes).toEqual([40*1024,32*1024]);
});

test("后端返回 413 文件校验错误时保留提示，不重复发送", async ({page}) => {
  let attempts=0;
  await page.route("**/files/0?offset=*",route=>{
    attempts++;
    return route.fulfill({status:413,json:{detail:"文件大小与清单不符"}});
  });
  await start(page,"清单校验失败",Buffer.alloc(1024*1024+1,65));
  await expect(page.getByRole("status")).toContainText("文件大小与清单不符");
  expect(attempts).toBe(1);
});

test("分块遇到 429 后原位重试，成功后继续上传",async({page})=>{
  const offsets:string[]=[];
  await page.route("**/files/0?offset=*",route=>{
    offsets.push(new URL(route.request().url()).searchParams.get("offset")!);
    if (offsets.length===2) return route.fulfill({status:429,headers:{"Retry-After":"1"},json:{detail:"当前上传较多"}});
    return route.continue();
  });
  await start(page,"限流续传",Buffer.alloc(4*1024*1024+123,65));
  await expect(page.getByRole("status")).toContainText("草稿已保存",{timeout:15000});
  expect(offsets).toEqual(["0","4194304","4194304"]);
});

test("网关持续返回 429 时最多重试三次，可暂停等待并继续",async({page})=>{
  let attempts=0;
  await page.route("**/files/0?offset=*",route=>{
    attempts++;
    return route.fulfill({status:429,body:"Too Many Requests"});
  });
  await start(page,"限流暂停",Buffer.from("<p>retry</p>"));
  const status=page.getByRole("status");
  await expect(status).toContainText("自动重试");
  await button(page,"暂停上传").click();
  await expect(status).toContainText("已暂停");
  const paused=attempts;
  await button(page,"继续上传").click();
  await expect(status).toContainText("请稍后继续上传",{timeout:15000});
  expect(attempts-paused).toBe(4);
});

test("断线后刷新页面，验证原文件，从上次分块继续上传并删除草稿", async ({page}) => {
  test.setTimeout(60000);
  const name="分块续传测试";
  const bytes=Buffer.alloc(4*1024*1024+123,65);
  const offsets:string[]=[];
  let creates=0;
  page.on("request",r=>{
    if(r.method()==="POST" && r.url().endsWith("/games/versions")) creates++;
  });
  await page.route("**/files/0?offset=*", route=>{
    offsets.push(new URL(route.request().url()).searchParams.get("offset")!);
    return offsets.length===2 ? route.abort() : route.continue();
  });
  await start(page,name,bytes);
  await expect(page.getByRole("status")).toContainText("可选择原文件",{timeout:15000});
  await page.reload();
  await button(page,"我的投稿").click();
  const card=page.getByRole("article").filter({hasText:name});
  await card.getByText("继续上传").click();
  const file=page.getByLabel("HTML 或 ZIP");
  await file.setInputFiles({name:"test.html",mimeType:"text/html",buffer:Buffer.alloc(bytes.length,66)});
  await button(page,"继续上传").click();
  await expect(page.getByRole("status")).toContainText("不一致");
  await file.setInputFiles({name:"test.html",mimeType:"text/html",buffer:bytes});
  await button(page,"继续上传").click();
  await expect(card).toContainText("草稿");
  expect(offsets).toEqual(["0","4194304","4194304"]);
  expect(creates).toBe(1);
  page.once("dialog",d=>d.accept());
  await card.getByText("删除草稿").click();
  await expect(page.getByRole("status")).toContainText("草稿已删除");
  await expect(card).toHaveCount(0);
});

test("正在上传时取消，任务不再出现在我的投稿中",async({page})=>{
  await page.route("**/files/*",()=>{});
  const pending=page.waitForRequest("**/files/*");
  await start(page,"取消测试",Buffer.from("<p>cancel</p>"));
  await pending;
  page.once("dialog",d=>d.accept());
  await button(page,"取消上传").click();
  await expect(page.getByRole("status")).toContainText("已取消上传");
  await page.reload();
  await button(page,"我的投稿").click();
  await expect(page.locator(".gh")).not.toContainText("加载中");
  await expect(page.getByText("取消测试")).toHaveCount(0);
});

test("暂停后继续使用已选择的文件，不新建投稿",async({page})=>{
  let creates=0;
  page.on("request",r=>{
    if(r.method()==="POST" && r.url().endsWith("/games/versions")) creates++;
  });
  await page.route("**/files/*",()=>{},{times:1});
  const pending=page.waitForRequest("**/files/*");
  await start(page,"暂停测试",Buffer.from("<p>pause</p>"));
  await pending;
  await button(page,"暂停上传").click();
  await expect(page.getByRole("status")).toContainText("已暂停");
  await button(page,"继续上传").click();
  const card=page.getByRole("article").filter({hasText:"暂停测试"});
  await expect(card).toContainText("草稿");
  expect(creates).toBe(1);
  page.once("dialog",d=>d.accept());
  await card.getByText("删除草稿").click();
  await expect(page.getByRole("status")).toContainText("草稿已删除");
});

test("手机端撤审、重新发布、固定链接和申请下架",async({page,context})=>{
  test.setTimeout(60000);
  await context.grantPermissions(["clipboard-write","clipboard-read"]);
  await page.setViewportSize({width:375,height:800});
  const title="回声测试";
  const card=page.getByRole("article").filter({hasText:title});
  await start(page,title,Buffer.from("<p>Echo</p>"));
  await expect(card.getByText("预览",{exact:true})).toBeVisible();
  await expect(card.getByText("分享",{exact:true})).toHaveCount(0);
  await card.getByText("提交审核").click();
  page.once("dialog",d=>d.accept());
  await card.getByText("撤回审核").click();
  await card.getByText("提交审核").click();
  await expect(card).toContainText("待审核");
  await button(page,"投稿审核").click();
  await card.getByText("通过并发布").click();
  await expect(card).toHaveCount(0);
  await button(page,"全部游戏").click();
  await card.getByRole("button",{name:"分享"}).click();
  await button(page,"复制链接").click();
  await expect(page.getByRole("dialog",{name:"分享游戏"})).toContainText("已复制");
  await button(page,"关闭分享").click();
  const link=await page.evaluate(()=>navigator.clipboard.readText());
  expect(link).toMatch(/\/games\?game=[a-f0-9]{32}$/);
  await button(page,"我的投稿").click();
  await card.getByText("编辑资料").click();
  await page.getByLabel("游戏名称").fill("回声新版");
  await button(page,"保存并提交审核").click();
  const latest=page.getByRole("article").filter({hasText:"回声新版"});
  await expect(latest).toContainText("待审核");
  await button(page,"投稿审核").click();
  await latest.getByText("通过并发布").click();
  await expect(latest).toHaveCount(0);
  await page.goto(link);
  await expect(page.locator(".gh-toolbar strong")).toHaveText("回声新版");
  await expect(page.frameLocator(".gh-player iframe").getByText("Echo")).toBeVisible();
  await button(page,"分享").click();
  await expect(page.getByRole("dialog",{name:"分享游戏"}).getByRole("img")).toBeVisible();
  await button(page,"关闭分享").click();
  await expect(page.frameLocator(".gh-player iframe").getByText("Echo")).toBeVisible();
  await page.goto("/games");
  await button(page,"我的投稿").click();
  await expect(latest).toContainText("已上线");
  await expect(latest.getByText("删除投稿")).toHaveCount(0);
  page.once("dialog",d=>d.accept("暂时停运"));
  await latest.getByText("申请下架").click();
  await expect(latest).toContainText("下架申请中");
  await button(page,"投稿审核").click();
  await expect(page.getByText("暂无待审核的投稿")).toBeVisible();
  await button(page,"上架管理").click();
  await expect(latest).toContainText("暂时停运");
  page.once("dialog",d=>d.accept());
  await latest.getByText("同意下架").click();
  await expect(latest).toContainText("重新上线");
  await expect(latest.getByText("分享",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:/审核通知/})).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(375);
  await page.goto(link);
  await expect(page.getByText("作品未上线或已下架。")).toBeVisible();
});

test("检修时前台关闭，后台仍可预览和审核投稿",async({page})=>{
  const title="检修期审核";
  await start(page,title,Buffer.from("<p>Maintenance preview</p>"));
  const card=page.getByRole("article").filter({hasText:title});
  await card.getByText("提交审核").click();
  await expect(card).toContainText("待审核");
  const maintenance=new URL(page.url());
  maintenance.port=String(Number(maintenance.port)+1);
  await page.goto(maintenance.origin+"/games?review=1");
  await expect(page.getByText("网站检修中")).toBeVisible();
  await page.goto(maintenance.origin+"/games/guide");
  await expect(page.getByText("网站检修中")).toBeVisible();
  await page.goto(maintenance.origin+"/admin");
  await button(page,"游戏审核").click();
  await expect(page).toHaveURL(maintenance.origin+"/admin/games");
  await expect(page.locator(".admin-heading h1")).toHaveText("游戏审核");
  await expect(button(page,"游戏审核")).toHaveAttribute("aria-pressed","true");
  await expect(button(page,"退出登录")).toBeVisible();
  await button(page,"用户管理").click();
  await expect(page.getByText("当前账号")).toBeVisible();
  await button(page,"游戏审核").click();
  await page.setViewportSize({width:320,height:640});
  await expect(card).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await card.getByText("预览").click();
  await expect(page.frameLocator(".gh-player iframe").getByText("Maintenance preview")).toBeVisible();
  await expect(page.locator(".admin-heading")).toHaveCount(0);
  await page.getByRole("link",{name:"返回审核"}).click();
  await card.getByText("通过并发布").click();
  await expect(card).toHaveCount(0);
  await button(page,"上架管理").click();
  await expect(card).toContainText("已上线");
  await card.getByText("开始游戏").click();
  await expect(page.frameLocator(".gh-player iframe").getByText("Maintenance preview")).toBeVisible();
  await page.getByRole("link",{name:"返回审核"}).click();
  await expect(button(page,"上架管理")).toHaveAttribute("aria-pressed","true");
  await page.getByRole("link",{name:"返回后台"}).click();
  await button(page,"退出登录").click();
  await expect(page.locator("#identity")).toBeVisible();
  await page.goto(maintenance.origin+"/admin/games");
  await expect(page.locator(".admin-page .panel").getByLabel("管理员账号")).toBeVisible();
  await expect(button(page,"登录")).toBeInViewport();
  await expect(card).toHaveCount(0);
});

test("管理员退回投稿后，作者只收到审核邮件", async ({page, browser}) => {
  test.setTimeout(60000);
  const author = await browser.newPage({baseURL:new URL(page.url()).origin});
  const path = process.env.E2E_INBOX!;
  try {
    await author.goto("/account");
    await button(author,"邮箱注册").click();
    await author.locator("#identity").fill("game-author@example.com");
    await button(author,"获取验证码").click();
    await expect(author.getByRole("status")).toContainText("本地预览",{timeout:15000});
    const code = readFileSync(path,"utf8").match(/验证码：([0-9]{4})$/m)?.[1];
    unlinkSync(path);
    if (!code) throw Error("未收到本地验证码");
    const password = randomBytes(20).toString("hex");
    await author.locator("#code").fill(code);
    await author.locator("#password").fill(password);
    await author.locator("#confirm").fill(password);
    await button(author,"注册").click();
    await expect(author.getByText("退出登录")).toBeVisible();
    let noticeQueries=0;
    author.on("request",r=>{if(r.url().includes("/games/notices")) noticeQueries++;});
    await author.goto("/games");
    await start(author,"花灯邮局",Buffer.from("<p>Post</p>"));
    await button(author,"提交审核").click();
    await expect(author.getByRole("article")).toContainText("待审核");
    await button(page,"投稿审核").click();
    page.once("dialog",d=>d.accept("请补充玩法说明"));
    await page.getByRole("article").filter({hasText:"花灯邮局"}).getByText("退回").click();
    await expect.poll(()=>existsSync(path),{timeout:15000}).toBe(true);
    const text=readFileSync(path,"utf8");
    expect(text).toContain("花灯邮局");
    expect(text).toContain("投稿已退回");
    expect(text).toContain("请补充玩法说明");
    await author.reload();
    await button(author,"我的投稿").click();
    await expect(author.getByRole("article")).toContainText("已退回");
    author.once("dialog",d=>d.dismiss());
    await button(author,"删除投稿").click();
    await expect(author.getByRole("article")).toContainText("已退回");
    author.once("dialog",d=>d.accept());
    await button(author,"删除投稿").click();
    await expect(author.getByRole("status")).toContainText("投稿已删除");
    await expect(author.getByRole("article")).toHaveCount(0);
    await expect(author.getByText(/审核通知|全部标为已读/)).toHaveCount(0);
    expect(noticeQueries).toBe(0);
  } finally {
    if (existsSync(path)) unlinkSync(path);
    await author.close();
  }
});
