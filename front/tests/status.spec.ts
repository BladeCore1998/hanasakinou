import { expect, test } from "@playwright/test";
import { site } from "../lib/content";

for (const [width, height] of [[1440, 900], [390, 844]]) {
  test(`检修插画与 404 导航 ${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.goto("/maintenance");
    await expect(page.getByRole("heading", { name: "网站检修中" })).toBeVisible();
    await expect(page.getByRole("link", { name: "进入直播间" })).toHaveAttribute("href", site.liveUrl);
    await page.getByRole("img", { name: /小花浓.*按住.*散热盖.*花咲浓.*拧紧/ }).evaluate((img: HTMLImageElement) => img.decode());
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: testInfo.outputPath("maintenance.png"), fullPage: true });

    const response = await page.goto("/songs/missing-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "页面走丢了" })).toBeVisible();
    await page.getByRole("img", { name: /拿反了的地图/ }).evaluate((img: HTMLImageElement) => img.decode());
    await page.waitForLoadState("networkidle");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: testInfo.outputPath("not-found.png"), fullPage: true });
    await page.getByRole("link", { name: "返回首页" }).click();
    await expect(page).toHaveURL("/");
  });
}
