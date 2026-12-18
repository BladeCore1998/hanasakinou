import {expect, test, type Page} from "@playwright/test";

const frame = (page:Page) => page.frameLocator(".gh-player iframe");

async function login(page: Page) {
  await page.goto("/games?game=encore");
  await expect(page.locator(".gh-player iframe")).toHaveAttribute("src",/^http:\/\/localhost:\d+\/play\/encore-v1\/live\/index\.html$/);
  await frame(page).getByRole("button",{name:"登录挑战"}).tap();
  await page.locator("#identity").fill("editor");
  await page.locator("#password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button",{name:"登录",exact:true}).click();
  await expect(frame(page).getByLabel("上榜昵称")).toBeVisible();
}

test.use({screenshot:"off",hasTouch:true,actionTimeout:8000});

test("游客试玩、结算、重开和随后登录均不向排行榜提交成绩",async ({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  const writes: string[] = [];
  page.on("request",request=>{
    if (request.method()==="POST" && request.url().includes("/games/encore/")) writes.push(request.url());
  });
  await page.goto("/games?play=encore-v1");
  await frame(page).getByRole("button",{name:"免登录试玩"}).tap();
  const board = frame(page).locator("canvas");
  await expect(frame(page).getByRole("button",{name:"暂停"})).toBeEnabled();
  await board.tap();
  await expect(async()=>{
    if ((await frame(page).getByTestId("score").textContent())==="0") await board.tap();
    await expect(frame(page).getByTestId("score")).toHaveText("10",{timeout:1100});
  }).toPass({timeout:6000});
  await frame(page).getByRole("button",{name:"暂停"}).click();
  await frame(page).getByText("结束本局").click();
  await expect(frame(page).getByText("试玩成绩仅保存在本机，不计入排行榜")).toBeVisible();
  await page.screenshot({path:info.outputPath("trial-result.png")});
  await frame(page).getByText("再来一局").click();
  await expect(frame(page).getByTestId("score")).toHaveText("0");
  await expect(frame(page).getByText("本机最高")).toHaveText("本机最高10");
  await frame(page).getByRole("button",{name:"暂停"}).click();
  await frame(page).getByText("返回小游戏").click();
  await frame(page).getByText("图鉴",{exact:true}).click();
  await expect(frame(page).getByRole("button",{name:"2 · 围巾浓"})).toBeEnabled();
  await frame(page).getByLabel("关闭图鉴").click();
  await login(page);
  await frame(page).getByText("自由练习").click();
  await expect(frame(page).getByText("本机最高")).toHaveText("本机最高0");
  expect(writes).toEqual([]);
});

test("账号服务不可用时仍可免登录试玩",async ({page})=>{
  await page.route("**/api/v1/me",route=>route.fulfill({status:503,json:{}}));
  await page.goto("/games?play=encore-v1");
  await expect(frame(page).getByText(/账号服务暂不可用/)).toBeVisible();
  await frame(page).getByRole("button",{name:"免登录试玩"}).tap();
  await expect(frame(page).getByRole("button",{name:"暂停"})).toBeEnabled();
  await frame(page).locator("canvas").press("Space");
  await expect(frame(page).getByRole("button",{name:"摇铃"})).toBeEnabled();
});

test("练习支持拖动、触屏、遮罩暂停、图鉴、摇铃与重新开局",async ({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  await login(page);
  await frame(page).getByText("自由练习").click();
  const board = frame(page).locator("canvas");
  const bell = frame(page).getByRole("button",{name:"摇铃"});
  await expect(frame(page).getByRole("button",{name:"暂停"})).toBeEnabled();
  await expect(bell).toBeDisabled();
  const rect = (await board.boundingBox())!;
  await page.mouse.move(rect.x+35,rect.y+110);
  await page.mouse.down();
  await page.mouse.move(rect.x+140,rect.y+150);
  await page.mouse.up();
  await expect(bell).toBeEnabled();
  await expect(async()=>{
    await board.tap({position:{x:140,y:150}});
    await expect(frame(page).getByTestId("score")).toHaveText("10",{timeout:1100});
  }).toPass({timeout:6000});
  await page.screenshot({path:info.outputPath("practice.png")});
  await bell.click();
  await expect(frame(page).getByText("已用")).toBeDisabled();
  await frame(page).getByText("图鉴").click();
  await frame(page).getByRole("button",{name:/2 · 围巾浓/}).click();
  await expect(frame(page).getByText("全部造型")).toBeVisible();
  await frame(page).getByLabel("关闭图鉴").click();
  await frame(page).getByText("继续游戏").click();
  await frame(page).locator("body").evaluate(()=>window.dispatchEvent(new Event("blur")));
  await expect(frame(page).getByText("中场休息")).toBeVisible();
  await frame(page).getByText("继续游戏").click();
  await frame(page).getByText("重开",{exact:true}).click();
  await frame(page).getByText("确认重开").click();
  await expect(frame(page).getByTestId("score")).toHaveText("0");
  await expect(frame(page).getByText("本机最高")).toContainText("10");
  await frame(page).getByLabel("暂停",{exact:true}).click();
  await frame(page).getByText("返回小游戏").click();
  await expect(board).toHaveCount(0);
});

test("登录投放，网络失败重试，双榜切换且游客可查榜",async ({page},info)=>{
  await page.setViewportSize({width:1366,height:850});
  await login(page);
  await frame(page).getByLabel("上榜昵称").fill("星夜小浓");
  await frame(page).getByText(/开始游戏/).click();
  await expect(frame(page).getByRole("button",{name:"暂停"})).toBeEnabled();
  await expect(frame(page).getByText("摇铃")).toHaveCount(0);
  const board = frame(page).locator("canvas");
  await board.press("ArrowLeft");
  await board.press("Space");
  await expect(async()=>{
    await board.press("Space");
    await expect(frame(page).getByTestId("score")).toHaveText("10",{timeout:1000});
  }).toPass({timeout:5000});
  await page.screenshot({path:info.outputPath("challenge.png")});
  await page.route("**/games/encore/settle",async route=>{
    await route.fetch();
    await route.abort();
  },{times:1});
  await board.press("Escape");
  await frame(page).getByText("结束本局").click();
  await frame(page).getByText("重试同步").click();
  await expect(frame(page).getByText("成绩已同步")).toBeVisible();
  await frame(page).getByLabel("印昵称").check();
  const download = page.waitForEvent("download");
  await frame(page).getByText("保存圣诞贺卡").click();
  const card = await download;
  expect(card.suggestedFilename()).toContain("返场-10");
  await card.saveAs(info.outputPath("card.png"));
  await frame(page).getByText("排行",{exact:true}).click();
  await expect(frame(page).getByText("星夜小浓")).toHaveCount(1);
  await expect(frame(page).getByText(/我的排名/)).toBeVisible();
  await page.screenshot({path:info.outputPath("ranking.png")});
  await frame(page).getByText("最快返场榜").click();
  await expect(frame(page).getByText(/还没有纪录/)).toBeVisible();
  await frame(page).getByLabel("关闭排行榜").click();
  await frame(page).getByText("再来一局").click();
  await expect(frame(page).getByTestId("score")).toHaveText("0");
  await page.context().clearCookies();
  await page.goto("/games?play=encore-v1");
  await expect(frame(page).getByRole("button",{name:"免登录试玩"})).toBeVisible();
  await frame(page).getByText("排行榜",{exact:true}).click();
  await expect(frame(page).getByText("星夜小浓")).toBeVisible();
  await expect(frame(page).getByText(/我的排名/)).toHaveCount(0);
});

test("切换账号后重进练习，不能继承上一账号的图鉴和记录",async ({page})=>{
  await login(page);
  await page.evaluate(()=>{
    localStorage.setItem("hana:encore:another:best","4990");
    localStorage.setItem("hana:encore:another:album","511");
  });
  await frame(page).getByText("自由练习").click();
  await expect(frame(page).getByText("本机最高")).toContainText("0");
  await frame(page).getByText("图鉴").click();
  await expect(frame(page).getByRole("button",{name:"9 · 未解锁"})).toBeDisabled();
  await frame(page).getByLabel("关闭图鉴").click();
  await page.context().clearCookies();
  await page.reload();
  await expect(frame(page).getByRole("button",{name:"登录挑战"})).toBeVisible();
  await expect(frame(page).locator("canvas")).toHaveCount(0);
});

test("手机小屏和桌面无水平溢出，棋盘和按钮同屏",async ({page},info)=>{
  await login(page);
  await frame(page).getByText("自由练习").click();
  await expect(frame(page).getByRole("button",{name:"暂停"})).toBeEnabled();
  for(const [width,height] of [[320,568],[375,667],[390,844],[768,1024],[1440,900]]) {
    await page.setViewportSize({width,height});
    await frame(page).locator(".encore").evaluate(s=>s.scrollIntoView({block:"start"}));
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await expect(frame(page).locator(".board")).toBeInViewport({ratio:.99});
    await expect(frame(page).locator(".enc-tools")).toBeInViewport({ratio:.99});
    await page.screenshot({path:info.outputPath("stage-"+width+".png")});
  }
});
