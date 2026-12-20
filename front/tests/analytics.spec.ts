import { expect, test } from "@playwright/test";

test("仅登录后台的管理员能查看访问量，前台访问更新趋势", async ({page, context}, info) => {
  const button = (name:string) => page.getByRole("button", {name,exact:true});
  await page.goto("/admin?tab=analytics");
  await expect(page.getByLabel("管理员账号")).toBeVisible();
  await expect(button("数据分析")).toHaveCount(0);
  await page.getByLabel("管理员账号").fill("editor");
  await page.getByLabel("密码").fill(process.env.E2E_PASSWORD!);
  await button("登录").click();
  await expect(button("数据分析")).toHaveAttribute("aria-pressed","true");
  const total = page.locator(".analytics-metrics dd").first();
  await expect(total).toBeVisible();
  const before = Number((await total.innerText()).replaceAll(",",""));
  const front = await context.newPage();
  const visit = front.waitForResponse("**/api/v1/visits");
  await front.goto("/games");
  expect(await (await visit).json()).toEqual({recorded:true});
  await expect(front.locator("footer")).not.toContainText("访问");
  await front.close();
  await button("刷新数据").click();
  await expect(total).toHaveText((before+1).toLocaleString("zh-CN"));
  const days = page.getByRole("group",{name:"按日查看访问次数"}).getByRole("button");
  await expect(days).toHaveCount(7);
  await page.screenshot({path:info.outputPath("analytics.png"),fullPage:true});
  await button("近 30 天").click();
  await expect(days).toHaveCount(30);
  await days.first().click();
  await expect(days.first()).toHaveAttribute("aria-pressed","true");
  for (const width of [320,375]) {
    await page.setViewportSize({width,height:812});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await expect(days.last()).toBeVisible();
  }
  await page.screenshot({path:info.outputPath("analytics-month.png"),fullPage:true});
  await button("全部").click();
  await expect(button("全部")).toHaveAttribute("aria-pressed","true");
  await expect(page.getByText("全部时间 · 共 "+(before+1).toLocaleString("zh-CN")+" 次")).toBeVisible();
  await button("近 7 天").click();
  await expect(days).toHaveCount(7);
  await page.screenshot({path:info.outputPath("analytics-mobile.png"),fullPage:true});
  await button("歌单管理").click();
  await button("数据分析").click();
  await expect(total).toHaveText((before+1).toLocaleString("zh-CN"));
  await button("退出登录").click();
  await expect(page.getByLabel("管理员账号")).toBeVisible();
  await expect(total).toHaveCount(0);
});

test("普通账号直达数据分析页不会请求后台统计", async ({page}) => {
  let requests = 0;
  await page.route("**/api/v1/me", route => route.fulfill({json:{
    username:"reader", email:null, nickname:"读者", admin:false, avatar_url:null,
  }}));
  page.on("request", req => { if (new URL(req.url()).pathname.endsWith("/admin/analytics")) requests++; });
  await page.goto("/admin?tab=analytics");
  await expect(page.getByText("此账号没有管理权限")).toBeVisible();
  await expect(page.getByText("数据分析")).toHaveCount(0);
  expect(requests).toBe(0);
});

test("全部保留早期累计和超过 30 天的记录，可按月查看每日明细", async ({page},info) => {
  await page.route("**/api/v1/me", route => route.fulfill({json:{
    username:"editor", email:null, nickname:"管理员", admin:true, avatar_url:null,
  }}));
  const history = Array.from({length:120}, (_,i)=>({
    date:new Date(Date.UTC(2026,8,1+i)).toISOString().slice(0,10), visits:10+i%13,
  }));
  const sum = (days:typeof history) => days.reduce((total,day)=>total+day.visits,0);
  const visits = sum(history)+125;
  await page.route("**/api/v1/admin/analytics?*", route=>{
    const period = new URL(route.request().url()).searchParams.get("period");
    const daily = period==="all" ? history : history.slice(period==="7d" ? -7 : -30);
    return route.fulfill({json:{daily,visits,period_visits:period==="all" ? visits : sum(daily),
      undated_visits:period==="all" ? 125 : 0}});
  });
  await page.goto("/admin?tab=analytics");
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  await button("全部").click();
  await expect(page.getByText(/125 次早期访问/)).toBeVisible();
  await expect(page.getByRole("group",{name:"按月查看访问次数"}).getByRole("button")).toHaveCount(4);
  await page.screenshot({path:info.outputPath("analytics-history.png"),fullPage:true});
  await page.getByLabel("按月查看每日明细").selectOption("2026-09");
  await expect(button("2026-09-01，10 次访问")).toBeVisible();
  await expect(page.getByText("2026-09 · 共 "+sum(history.slice(0,30))+" 次")).toBeVisible();
  await button("近 30 天").click();
  await expect(button("2026-09-01，10 次访问")).toHaveCount(0);
  await expect(page.getByLabel("按月查看每日明细")).toHaveCount(0);
});
