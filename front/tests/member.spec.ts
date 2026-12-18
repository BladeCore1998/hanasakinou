import { randomBytes } from "node:crypto";
import { readFileSync, unlinkSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// 避免错误截图包含临时验证码。只在没有表单值时显式留图。
test.use({ screenshot: "off", hasTouch: true, viewport: { width: 390, height: 844 }, actionTimeout:15000 });

async function verifyEmail(page: Page, password: string, email = "encore@example.com") {
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByRole("button", { name: "获取验证码" }).click();
  await expect(page.getByRole("status")).toContainText("本地预览", { timeout: 15000 });
  const file = process.env.E2E_INBOX!;
  const message = readFileSync(file, "utf8");
  unlinkSync(file);
  const code = message.match(/验证码：([0-9]{4})$/m)?.[1];
  if (!code) throw new Error("本地 SMTP 未收到格式正确的验证码");
  const field = page.getByLabel("邮箱验证码");
  await expect(field).toHaveAttribute("maxlength", "4");
  await field.fill(code);
  for (const input of [page.locator("#password"), page.getByLabel("确认密码")]) {
    await expect(input).toHaveAttribute("minlength", "8");
    await expect(input).toHaveAttribute("maxlength", "64");
    await input.fill(password);
  }
}

test("普通用户在我的账号修改密码并用新密码登录", async ({ page }, info) => {
  test.setTimeout(60000);
  const email = "password@example.com";
  const password = randomBytes(20).toString("hex");
  const updated = randomBytes(20).toString("hex");
  await page.goto("/account");
  await page.getByRole("button", { name: "邮箱注册" }).click();
  await verifyEmail(page, password, email);
  await page.getByRole("button", { name: "注册", exact: true }).click();
  await page.getByRole("button", { name: "修改密码" }).click();
  const current = page.getByLabel("当前密码");
  const next = page.getByLabel("新密码", { exact: true });
  const confirm = page.getByLabel("确认新密码");
  const submit = page.getByRole("button", { name: "确认修改" });
  const error = page.locator(".password-settings").getByRole("alert");
  await expect(current).toHaveAttribute("maxlength", "128");
  await expect(next).toHaveAttribute("maxlength", "64");
  await page.setViewportSize({ width: 320, height: 640 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.screenshot({ path: info.outputPath("password.png"), fullPage: true });
  await current.fill(password);
  await next.fill(updated);
  await confirm.fill(password);
  await submit.click();
  await expect(error).toHaveText("两次输入的密码不一致");
  await confirm.fill(updated);
  await current.fill(randomBytes(20).toString("hex"));
  await submit.click();
  await expect(error).toHaveText("当前密码错误");
  await current.fill(password);
  await submit.click();
  await expect(page.getByText("密码已修改，其他设备需要重新登录。")).toBeVisible();
  await expect(current).toHaveCount(0);
  await page.reload();
  await page.getByText("退出登录").click();
  const login = page.getByRole("button", { name: "登录", exact: true });
  await page.locator("#identity").fill(email);
  await page.locator("#password").fill(password);
  await login.click();
  await expect(page.getByText("账号或密码错误")).toBeVisible();
  await page.locator("#password").fill(updated);
  await login.click();
  await expect(page.getByText("退出登录")).toBeVisible();
});

test("邮箱注册、开局合成、暂停、改密、重新登录", async ({ page }, info) => {
  test.setTimeout(80000);
  const password = randomBytes(32).toString("hex");
  await page.goto("/about");
  await expect(page.locator("h1")).toHaveText("花咲浓Official");
  await page.screenshot({ path: info.outputPath("about.png"), fullPage: true });
  await page.getByRole("link", { name: "小游戏" }).click();
  await page.getByRole("article").filter({hasText:"花咲浓的圣诞返场"}).getByRole("link", {name:"开始游戏"}).click();
  const game = page.frameLocator(".gh-player iframe");
  await expect(game.getByRole("button", { name: "登录挑战" })).toBeVisible();
  await expect(game.getByRole("button", { name: "免登录试玩" })).toBeVisible();
  await expect(game.locator("canvas")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("games.png"), fullPage: true });
  await game.getByRole("button", { name: "登录挑战" }).click();
  await page.getByRole("button", { name: "邮箱注册" }).click();
  await page.screenshot({ path: info.outputPath("register.png"), fullPage: true });
  await verifyEmail(page, password);
  await page.getByRole("button", { name: "注册", exact: true }).click();
  await game.getByRole("button", { name: "开始游戏" }).click({ timeout: 12000 });
  const board = game.locator("canvas");
  await expect(game.getByRole("button", { name: "暂停" })).toBeEnabled({timeout: 12000});
  await board.tap();
  await board.press("Space", { delay: 50 });
  await expect(async () => {
    if ((await game.getByTestId("score").textContent()) === "0") await board.press("Space");
    await expect(game.getByTestId("score")).toHaveText("10", { timeout: 1200 });
  }).toPass({timeout: 4500});
  await expect(game.getByText(/第一盏花灯亮啦/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("gameplay.png"), fullPage: true });
  await game.locator("body").evaluate(() => window.dispatchEvent(new Event("blur")));
  await game.getByText("继续游戏").click();
  await game.getByRole("button", {name:"暂停"}).click();
  await game.getByText("继续游戏").click();
  await board.press("Escape");
  await game.getByText("结束本局").click();
  await expect(game.getByText("演出谢幕")).toBeVisible();
  await expect(game.getByText("成绩已同步")).toBeVisible();
  await page.getByRole("link", { name:"我的账号" }).click();
  await page.getByText("退出登录").click();
  await page.getByText("忘记密码？").click();
  const updated = randomBytes(4).toString("hex");
  await verifyEmail(page, updated);
  await page.getByRole("button", { name: "重置密码" }).click();
  await expect(page.getByText("密码已更新，请使用新密码登录。")).toBeVisible();
  await page.locator("#password").fill(updated);
  await page.getByRole("button", { name: "登录", exact:true }).click();
  await expect(page.getByText("退出登录")).toBeVisible();
});
