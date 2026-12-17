import { randomBytes } from "node:crypto";
import { readFileSync, unlinkSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// 避免错误截图包含临时验证码。只在没有表单值时显式留图。
test.use({ screenshot: "off", hasTouch: true, viewport: { width: 390, height: 844 } });

async function verifyEmail(page: Page, password: string) {
  await page.getByLabel("邮箱", { exact: true }).fill("encore@example.com");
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

test("邮箱注册、开局合成、暂停、改密、重新登录", async ({ page }, info) => {
  test.setTimeout(80000);
  const password = randomBytes(32).toString("hex");
  await page.goto("/about");
  await expect(page.locator("h1")).toHaveText("花咲浓Official");
  await page.screenshot({ path: info.outputPath("about.png"), fullPage: true });
  await page.getByRole("link", { name: "小游戏" }).click();
  await expect(page.getByRole("button", { name: "登录挑战" })).toBeVisible();
  await expect(page.getByRole("button", { name: "免登录试玩" })).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("games.png"), fullPage: true });
  await page.getByRole("button", { name: "登录挑战" }).click();
  await page.getByRole("button", { name: "邮箱注册" }).click();
  await page.screenshot({ path: info.outputPath("register.png"), fullPage: true });
  await verifyEmail(page, password);
  await page.getByRole("button", { name: "注册", exact: true }).click();
  await page.getByRole("button", { name: "开始游戏" }).click({ timeout: 12000 });
  const board = page.locator("canvas");
  await expect(page.getByRole("button", { name: "暂停" })).toBeEnabled({timeout: 12000});
  await board.tap();
  await board.press("Space", { delay: 50 });
  await expect(async () => {
    if ((await page.getByTestId("score").textContent()) === "0") await board.press("Space");
    await expect(page.getByTestId("score")).toHaveText("10", { timeout: 1200 });
  }).toPass({timeout: 4500});
  await expect(page.getByText(/第一盏花灯亮啦/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("gameplay.png"), fullPage: true });
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.getByText("继续游戏").click();
  await page.getByRole("button", {name:"暂停"}).click();
  await page.getByText("继续游戏").click();
  await board.press("Escape");
  await page.getByText("结束本局").click();
  await expect(page.getByText("演出谢幕")).toBeVisible();
  await expect(page.getByText("成绩已同步")).toBeVisible();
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
