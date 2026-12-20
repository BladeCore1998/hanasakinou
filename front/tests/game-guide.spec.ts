import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

async function download(page: Page, name: string) {
  const pending = page.waitForEvent("download");
  await page.getByRole("link", { name }).click();
  return pending;
}

test("游客从大厅查看开发指南、复制示例和下载 Markdown", async ({ page, context }, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto("/games");
  await page.getByRole("link", { name: "开发指南" }).click();
  await expect(page).toHaveURL("/games/guide");
  await expect(page.getByRole("heading", { name: "小游戏开发指南" })).toBeVisible();
  await expect(page.locator("article script")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("guide-desktop.png") });

  const file = await download(page, "下载 Markdown");
  const source = readFileSync("public/guides/game-development.md", "utf8");
  expect(readFileSync(await file.path(), "utf8")).toBe(source);
  const example = source.split("```html")[1].split("```")[0].trim().replaceAll("\r\n", "\n");
  await page.getByRole("button", { name: "复制代码" }).first().click();
  await expect(page.getByRole("button", { name: "已复制" })).toBeVisible();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard.replaceAll("\r\n", "\n")).toBe(example);

  const toc = page.getByRole("navigation", { name: "指南目录" });
  const link = toc.getByRole("link", { name: "本机与云存档" });
  await link.click();
  await expect(page.getByRole("heading", { name: "本机与云存档" })).toBeInViewport();
  await expect(link).toHaveAttribute("aria-current", "location");
  await expect(page.getByText("64 KiB 是上限")).toBeVisible();
  await page.screenshot({ path: info.outputPath("guide-saves.png") });
  await page.getByRole("link", { name: "返回小游戏大厅" }).click();
  await expect(page).toHaveURL("/games");
});

test("手机目录能跳到每个章节，代码和表格不撑宽页面", async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/games/guide");
  const toc = page.getByRole("navigation", { name: "指南目录" });
  const toggle = toc.getByRole("button", { name: /目录/ });
  await expect(toggle).toBeVisible();
  await page.screenshot({ path: info.outputPath("guide-phone.png") });
  const titles = await page.locator("article h2").allTextContents();
  expect(titles).toContain("接入 SDK");
  for (const title of titles) {
    await toggle.click();
    await toc.getByRole("link", { name: title, exact: true }).click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeInViewport();
    await expect(toggle).toContainText(title);
    if (title === "接入 SDK") await page.screenshot({ path: info.outputPath("guide-phone-sdk.png") });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test("填表后可另开指南，下载的 HTML 能在本地试玩中完成一局", async ({ page }, info) => {
  await page.goto("/account");
  await page.locator("#identity").fill("editor");
  await page.locator("#password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByText("退出登录")).toBeVisible();
  await page.goto("/games");
  await page.getByRole("button", { name: "投稿游戏" }).click();
  await page.getByLabel("游戏名称").fill("等花开");
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: "查看开发指南与示例" }).click();
  const guide = await popup;
  const example = await download(guide, "下载示例 HTML");
  expect(example.suggestedFilename()).toBe("index.html");
  const path = info.outputPath("index.html");
  await example.saveAs(path);
  expect(readFileSync(path, "utf8")).toBe(await guide.locator("pre code").first().textContent());
  await guide.close();

  await expect(page.getByLabel("游戏名称")).toHaveValue("等花开");
  await page.getByLabel("HTML 或 ZIP").setInputFiles(path);
  await page.getByRole("button", { name: "本地试玩" }).click();
  const game = page.frameLocator(".gh-player iframe");
  await game.getByRole("button", { name: "开始" }).click();
  await game.getByRole("button", { name: "花开了" }).click();
  await expect(game.getByRole("status")).toHaveText(/^反应时间 \d+ 毫秒$/);
  await expect(game.getByRole("button", { name: "再玩一次" })).toBeEnabled();
  await expect(page.getByRole("dialog", { name: "本地试玩" }).getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("guide-play.png") });
});
