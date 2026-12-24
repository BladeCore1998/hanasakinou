import { randomBytes } from "node:crypto";
import { readFileSync, unlinkSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// 避免错误截图包含临时验证码。只在没有表单值时显式留图。
test.use({ screenshot: "off", hasTouch: true, viewport: { width: 390, height: 844 }, actionTimeout:15000 });

async function enterCode(page: Page, email: string) {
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
}

async function verifyEmail(page: Page, password: string, email = "member-reset@example.com") {
  await enterCode(page, email);
  for (const input of [page.locator("#password"), page.getByLabel("确认密码")]) {
    await expect(input).toHaveAttribute("minlength", "8");
    await expect(input).toHaveAttribute("maxlength", "64");
    await input.fill(password);
  }
}

test("发信 503 自动填写临时注册码，注册后可用账号登录并补绑邮箱", async ({ page }) => {
  test.setTimeout(80000);
  const password = randomBytes(20).toString("hex");
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/account");
  await page.getByRole("button", { name: "邮箱注册" }).click();
  await page.locator("#identity").fill("outage@example.com");
  await page.getByText("获取验证码").click();
  const temporary = page.getByLabel("临时注册码");
  await expect(temporary).toHaveValue(/^[0-9]{4}$/);
  await expect(temporary).toHaveAttribute("readonly", "");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const username = await page.getByLabel("请保存登录账号").inputValue();
  await page.locator("#password").fill(password);
  await page.getByLabel("确认密码").fill(password);
  await page.getByRole("button", { name: "注册", exact: true }).click();
  await expect(page.locator(".profile-email")).toHaveText(username);
  await page.getByText("退出登录").click();
  await page.locator("#identity").fill(username);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByText("绑定邮箱", { exact: true }).click();
  await enterCode(page, "recovered@example.com");
  await page.getByLabel("当前密码").fill(password);
  await page.getByText("确认绑定").click();
  await expect(page.locator(".profile-email")).toHaveText("recovered@example.com");
});

test("普通 503、切换邮箱和找回密码不会自动填码", async ({ page }) => {
  await page.goto("/account");
  await page.getByRole("button", { name: "邮箱注册" }).click();
  const email = page.locator("#identity");
  const send = page.getByText("获取验证码");
  const error = page.locator(".auth-form").getByRole("alert");
  await email.fill("unavailable@example.com");
  await page.route("**/api/v1/auth/email-code", route => {
    const { email } = route.request().postDataJSON();
    const fallback = email === "unavailable@example.com" ? undefined : { username: "fan_" + "a".repeat(20), code: "0012" };
    return route.fulfill({ status: 503, json: { fallback } });
  });
  await send.click();
  await expect(error).toHaveText("服务暂不可用");
  await expect(page.getByLabel("邮箱验证码")).toHaveValue("");
  await email.fill("temp@example.com");
  await send.click();
  await expect(page.getByLabel("临时注册码")).toHaveValue("0012");
  await email.fill("another@example.com");
  await expect(page.getByLabel("邮箱验证码")).toHaveValue("");
  await send.click();
  await expect(page.getByLabel("临时注册码")).toHaveValue("0012");
  await page.getByText("返回登录").click();
  await page.getByText("忘记密码？").click();
  await send.click();
  await expect(error).toContainText("暂时无法发送验证码");
  await expect(page.getByLabel("邮箱验证码")).toHaveValue("");
});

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

test("邮箱注册、改密、重新登录", async ({ page }, info) => {
  test.setTimeout(80000);
  const password = randomBytes(32).toString("hex");
  await page.goto("/about");
  await expect(page.locator("h1")).toHaveText("花咲浓Official");
  await page.screenshot({ path: info.outputPath("about.png"), fullPage: true });
  await page.goto("/account");
  await page.getByRole("button", { name: "邮箱注册" }).click();
  await page.screenshot({ path: info.outputPath("register.png"), fullPage: true });
  await verifyEmail(page, password);
  await page.getByRole("button", { name: "注册", exact: true }).click();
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
