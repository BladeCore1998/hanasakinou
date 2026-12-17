import { expect, test } from "@playwright/test";
import { site } from "../lib/content";

const liveUrl = "https://live.bilibili.com/21345204";

for (const [width, height] of [[1440, 950], [390, 844], [768, 1024]]) {
  test("首页布局 " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: site.name })).toBeVisible();
    await expect(page).toHaveTitle(/花咲浓Official/);
    await expect(page.locator("h1")).toHaveText("花咲浓Official");
    await expect(page.getByText(/直播日程/)).toHaveCount(0);
    const links = page.getByRole("link", { name: /直播间/ });
    await expect(links).toHaveCount(1);
    await expect(page.locator("header nav a")).toHaveText(["首页", "歌单", "小游戏"]);
    await expect(page.getByRole("link", {name: "关于我"})).toHaveAttribute("href","/about");
    for (const link of await links.all()) {
      await expect(link).toHaveAttribute("href", liveUrl);
      await expect(link).toHaveAttribute("target", "_blank");
    }
    await expect(page.getByRole("link", { name: "查看全部歌单" })).toBeVisible();
    await expect(page.getByText("樱花草")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: testInfo.outputPath("home-" + width + ".png"), fullPage: true });
  });
}

test("按歌曲搜索、收藏、刷新后取消收藏", async ({ page }) => {
  const title = "樱花草";
  await page.goto("/");
  await page.getByRole("link", { name: "浏览歌单" }).click();
  const search = page.getByRole("searchbox");
  await search.fill("无此歌曲123");
  await expect(page.getByText("没有找到歌曲")).toBeVisible();
  await search.fill(title);
  const favorite = page.getByRole("button", { name: "收藏 " + title, exact: true });
  await favorite.click();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "我的收藏" }).click();
  await expect(page).toHaveURL(/\/favorites$/);
  await page.reload();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await favorite.click();
  await expect(page.getByText("去逛逛歌单")).toBeVisible();
});

test("用户页面与管理入口可访问", async ({ page }) => {
  await page.goto("/admin");
  await page.getByRole("link", { name: "返回首页" }).click();
  await page.goto("/schedule");
  await expect(page).toHaveURL("/");
  await page.getByRole("link", { name: "关于我" }).click();
  await expect(page.getByRole("link", { name: "进入直播间" })).toHaveAttribute("href", liveUrl);
  await expect(page.getByRole("heading", { name: site.name, exact: true })).toBeVisible();
});

test("内容接口失败时保留站点，恢复后可手动重试", async ({ page }) => {
  const url = "**/api/v1/catalog";
  await page.route(url, route => route.fulfill({ status: 503, json: { detail: "unavailable" } }));
  await page.goto("/");
  await expect(page.getByText("重新加载")).toBeVisible();
  await expect(page.getByRole("link", { name: "进入直播间" })).toHaveAttribute("href", liveUrl);
  await page.unroute(url);
  await page.getByText("重新加载").click();
  await expect(page.getByText("樱花草")).toBeVisible();
});
