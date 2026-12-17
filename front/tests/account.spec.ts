import { expect, test } from "@playwright/test";

test("后台登录插画与找回密码适配桌面和手机", async ({ page }, info) => {
  const artwork = page.waitForResponse("**/wisteria/admin.webp");
  await page.goto("/admin");
  await expect(page.getByLabel("管理员账号")).toBeVisible();
  expect((await artwork).ok()).toBe(true);
  for (const [width, height] of [[1440, 900], [768, 1024], [390, 844], [320, 640]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByRole("button", { name: "登录", exact: true })).toBeInViewport();
    await page.screenshot({ path: info.outputPath("admin-" + width + ".png"), fullPage: true });
  }
  await page.getByText("忘记密码？").click();
  await expect(page.getByLabel("邮箱验证码")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByText("返回登录").click();
  await expect(page.getByLabel("管理员账号")).toBeVisible();
});

test("管理员发布、前台读取、账号收藏和退出", async ({ page }) => {
  await page.goto("/admin");
  await page.getByLabel("账号").fill("editor");
  await page.getByLabel("密码").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByText(/日程|直播日期/)).toHaveCount(0);
  await page.getByRole("button",{name:"新增歌曲"}).click();
  await page.getByLabel("标题").fill("测试歌曲");
  await page.getByLabel("歌曲编号").fill("demo-new");
  await page.getByLabel("歌手").fill("花咲浓Official");
  await page.getByLabel("语言").fill("中文");
  await page.getByRole("combobox").selectOption({label:"春蝶"});
  await page.getByRole("button", { name: /发\s*布/ }).click();
  await expect(page.getByText("发布成功")).toBeVisible();
  await page.goto("/songs");
  await page.getByRole("searchbox").fill("测试歌曲");
  await expect(page.getByText("测试歌曲")).toBeVisible();
  await page.getByRole("searchbox").fill("");
  const star = page.getByRole("button", { name: "收藏 晴天" });
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await page.goto("/favorites");
  await expect(star).toBeVisible();
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page.getByText("去逛逛歌单")).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByLabel("账号")).toBeVisible();
  await expect(page.getByLabel("标题")).toHaveCount(0);
});
