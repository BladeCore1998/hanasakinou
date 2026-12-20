import { expect, test } from "@playwright/test";
import { site } from "../lib/content";

const liveUrl = "https://live.bilibili.com/21345204";

test("全站访问量按前台页面记录，排序和后台不计入", async ({ page }) => {
  let visits = 0;
  await page.route("**/api/v1/visits", route => {
    expect(route.request().method()).toBe("POST");
    visits++;
    return route.fulfill({json:{recorded:true}});
  });
  await page.goto("/");
  const footer = page.locator("footer");
  await expect.poll(() => visits).toBe(1);
  await expect(footer).not.toContainText("访问");
  await page.getByRole("main").getByRole("link", { name: /小游戏/ }).click();
  await expect.poll(() => visits).toBe(2);
  await page.getByRole("button", {name:"最热门"}).click();
  await page.getByRole("button", {name:"最新"}).click();
  await page.reload();
  await expect.poll(() => visits).toBe(3);
  await expect(footer).not.toContainText("访问");
  await page.goto("/admin");
  await expect(page.getByRole("link", { name: "返回首页" })).toBeVisible();
  expect(visits).toBe(3);
});

for (const [width, height] of [[1440, 950], [390, 844], [768, 1024]]) {
  test("首页布局 " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: site.name })).toBeVisible();
    await expect(page).toHaveTitle(/花咲浓Official/);
    await expect(page.locator("h1")).toHaveText("花咲浓Official");
    await expect(page.getByText(/直播日程|虚拟主播/)).toHaveCount(0);
    const cards = page.getByRole("navigation", { name: "首页入口" });
    await expect(cards.getByRole("link")).toHaveCount(3);
    await expect(cards.getByRole("link", { name: /歌单/ })).toHaveAttribute("href", "/songs");
    await expect(cards.getByRole("link", { name: /小游戏/ })).toHaveAttribute("href", "/games");
    const live = cards.getByRole("link", { name: /直播间/ });
    await expect(live).toHaveAttribute("href", liveUrl);
    await expect(live).toHaveAttribute("target", "_blank");
    await expect(page.locator("header nav a")).toHaveText(["首页", "歌单", "小游戏"]);
    await expect(page.getByRole("link", {name: "关于我"})).toHaveAttribute("href","/about");
    await expect(page.locator("main .song")).toHaveCount(0);
    await expect(page.getByText("樱花草")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: testInfo.outputPath("home-" + width + ".png"), fullPage: true, animations: "disabled" });
  });
}

test("首页背景动效遵循系统减少动态效果设置", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("switch", { name: "背景动效" })).toHaveCount(0);
  await expect.poll(() => main.evaluate(element =>
    element.getAnimations({ subtree: true }).some(animation => animation.effect?.getTiming().iterations === Infinity)
  )).toBe(true);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => main.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(main.getByRole("link", { name: /歌单/ })).toBeVisible();
});

test("用户页共用导航栏背景图", async ({ page }) => {
  for (const path of ["/", "/songs", "/games", "/about", "/account"]) {
    await page.goto(path);
    const background = await page.locator(".site-header").evaluate(header => getComputedStyle(header).backgroundImage);
    expect(background, path).toContain("/wisteria/header.webp");
  }
});

test("按歌名搜索并显示匹配结果", async ({ page }) => {
  const title = "樱花草";
  await page.goto("/");
  await page.getByRole("main").getByRole("link", { name: /歌单/ }).click();
  await expect(page).toHaveURL(/\/songs$/);
  const search = page.getByRole("searchbox");
  await search.fill("无此歌曲123");
  await expect(page.getByText("没有找到歌曲")).toBeVisible();
  await search.fill(title);
  await expect(page.locator("li.song strong")).toHaveText([title]);
  await expect(page.getByRole("button", { name: /收藏/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "我的收藏" })).toHaveCount(0);
});

test("用户页面与管理入口可访问", async ({ page }) => {
  await page.goto("/admin");
  await page.getByRole("link", { name: "返回首页" }).click();
  await page.goto("/favorites");
  await expect(page).toHaveURL("/songs");
  await page.goto("/schedule");
  await expect(page).toHaveURL("/");
  await page.getByRole("link", { name: "关于我" }).click();
  await expect(page.getByRole("link", { name: "进入直播间" })).toHaveAttribute("href", liveUrl);
  await expect(page.getByRole("heading", { name: site.name, exact: true })).toBeVisible();
});

test("首页卡片直达小游戏", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("main").getByRole("link", { name: /小游戏/ }).click();
  await expect(page).toHaveURL(/\/games$/);
  await expect(page.getByRole("heading", { name: "小游戏大厅" })).toBeVisible();
});

test("首页不读取歌单，进入歌单后可重试失败请求", async ({ page }) => {
  const url = "**/api/v1/catalog";
  let requests = 0;
  await page.route(url, route => {
    requests++;
    return route.fulfill({ status: 503, json: { detail: "unavailable" } });
  });
  await page.goto("/");
  await expect(page.getByRole("main").getByRole("link", { name: /直播间/ })).toHaveAttribute("href", liveUrl);
  expect(requests).toBe(0);
  await page.getByRole("main").getByRole("link", { name: /歌单/ }).click();
  await expect(page.getByText("重新加载")).toBeVisible();
  await page.unroute(url);
  await page.getByText("重新加载").click();
  await expect(page.getByText("樱花草")).toBeVisible();
});
