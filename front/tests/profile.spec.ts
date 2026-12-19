import { randomBytes } from "node:crypto";
import { readFileSync, unlinkSync } from "node:fs";
import { expect, test } from "@playwright/test";

test.use({ screenshot: "off" });

test("首页显示昵称，长昵称省略后账号入口仍在右上角", async ({ page }, info) => {
  const nickname = "在紫藤花下听花咲浓唱歌的小花浓";
  await page.route("**/api/v1/me", route => route.fulfill({ json: {
    username: "reader", email: null, admin: true, nickname, avatar_url: null,
  } }));
  await page.goto("/");
  const account = page.getByRole("link", { name: "我的账号" });
  await expect(account).toHaveText(nickname);
  await expect(account.locator(".user-nickname")).toHaveAttribute("title", nickname);
  for (const width of [1280, 941, 546, 391, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const layout = await page.evaluate(() => {
      const brand = document.querySelector(".brand")!.getBoundingClientRect();
      const name = document.querySelector(".user-nickname")!;
      const box = name.getBoundingClientRect();
      return {
        sameRow: box.top >= brand.top && box.bottom <= brand.bottom,
        ellipsis: name.scrollWidth > name.clientWidth && getComputedStyle(name).textOverflow === "ellipsis",
        width: document.documentElement.scrollWidth,
      };
    });
    expect(layout).toEqual({ sameRow: true, ellipsis: true, width });
    if (width === 1280 || width === 320) {
      await page.screenshot({ path: info.outputPath("nickname-" + width + ".png") });
    }
  }
  await account.click();
  await expect(page).toHaveURL(/\/account$/);
});

test("同昵称账号能分到不同的草帽云，导航和资料页显示同一款", async ({ page }, info) => {
  const viewer = { username: "", email: null, admin: false, nickname: "小花浓", avatar_url: null };
  await page.route("**/api/v1/me", route => route.fulfill({ json: viewer }));
  const avatars = new Set<string>();
  for (const suffix of ["0", "1", "2", "3"]) {
    viewer.username = "fan_0000000000000000000" + suffix;
    await page.goto("/account");
    const photo = page.locator(".profile-photo img");
    await expect.poll(() => photo.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const src = await photo.evaluate(el => (el as HTMLImageElement).src);
    await expect.poll(() => page.locator(".user-link img").evaluate(el => (el as HTMLImageElement).src)).toBe(src);
    await page.screenshot({ path: info.outputPath("cloud-" + suffix + ".png") });
    avatars.add(src);
  }
  expect(avatars.size).toBe(4);
});

test("注册后编辑资料、管理员处理账号及恢复登录", async ({ page, browser }, info) => {
  test.setTimeout(100000);
  const email = "profile@example.com";
  const password = randomBytes(20).toString("hex");
  const login = async (identity: string, secret: string) => {
    await page.locator("#identity").fill(identity);
    await page.locator("#password").fill(secret);
    await page.getByRole("button", { name: "登录", exact: true }).click();
  };
  const logout = async () => {
    await page.getByText("退出登录").click();
    await expect(page.locator("#identity")).toBeVisible();
  };
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("/account");
  await page.getByText("邮箱注册").click();
  await page.locator("#identity").fill(email);
  await page.getByText("获取验证码").click();
  await expect(page.getByRole("status")).toContainText("本地预览", {timeout: 15000});
  const file = process.env.E2E_INBOX!;
  const code = readFileSync(file, "utf8").match(/验证码：([0-9]{4})$/m)?.[1];
  unlinkSync(file);
  if (!code) throw new Error("未收到本地验证码");
  await page.locator("#code").fill(code);
  await page.locator("#password").fill(password);
  await page.locator("#confirm").fill(password);
  await page.getByRole("button", {name: "注册", exact: true}).click();
  const nickname = page.getByLabel("昵称");
  await expect(nickname).toHaveValue(/^小花浓[0-9]{6}$/);
  const photo = page.locator(".profile-photo img");
  const avatarSrc = () => photo.evaluate(el => (el as HTMLImageElement).src);
  const original = await avatarSrc();
  expect(new URL(original).pathname).toMatch(/^\/xiaohuanong\/.+\.webp$/);
  await page.reload();
  await expect.poll(avatarSrc).toBe(original);
  await nickname.fill("紫藤小花");
  await page.getByLabel("更换头像").setInputFiles("public/wisteria/avatar.webp");
  await expect(page.locator(".profile-photo img")).toHaveAttribute("src", /^data:/);
  await page.getByText("保存资料").click();
  await expect(page.getByText("资料已保存")).toBeVisible();
  await expect(page.locator(".user-link")).toHaveText("紫藤小花");
  await page.reload();
  await expect(nickname).toHaveValue("紫藤小花");
  await expect.poll(() => page.locator(".profile-photo img").evaluate(el =>
    (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator(".profile-photo img")).toHaveAttribute("src", /\/avatar\//);
  await page.screenshot({path: info.outputPath("profile.png"), fullPage: true});
  await logout();
  await page.goto("/admin");
  await login("editor", process.env.E2E_PASSWORD!);
  await expect(page.locator(".account-id small")).toHaveText("editor");
  await page.getByText("用户管理").click();
  const row = page.locator(".member-row").filter({hasText: email});
  await expect(row.locator(".member-identity strong")).toHaveText("紫藤小花");
  await expect(row.locator(".member-identity small")).toHaveText(email);
  await row.getByText("编辑资料").click();
  for (const width of [1280, 320]) {
    await page.setViewportSize({width, height: 900});
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({path: info.outputPath("users-" + width + ".png"), fullPage: true});
  }
  await row.getByLabel("昵称").fill("紫藤花开");
  await row.getByLabel("重置头像").check();
  await expect.poll(() => row.locator("img").evaluate(el => (el as HTMLImageElement).src)).toBe(original);
  page.once("dialog", dialog => dialog.accept());
  await row.getByText("保存修改").click();
  await expect(row).toContainText("紫藤花开");
  await page.getByRole("searchbox").fill("紫藤花开");
  await page.getByText("查询", {exact: true}).click();
  await expect(page.locator(".member-row")).toHaveCount(1);
  page.once("dialog", dialog => dialog.accept());
  await row.getByText("停用账号").click();
  await expect(row.getByText("已停用")).toBeVisible();
  const visitor = await browser.newPage();
  try {
    await visitor.goto(new URL("/account", page.url()).href);
    await visitor.locator("#identity").fill(email);
    await visitor.locator("#password").fill(password);
    await visitor.getByRole("button", {name: "登录", exact: true}).click();
    await expect(visitor.getByText("账号已停用，请联系管理员")).toBeVisible();
  } finally {
    await visitor.close();
  }
  page.once("dialog", dialog => dialog.accept());
  await row.getByText("恢复账号").click();
  await expect(row.getByText("正常")).toBeVisible();
  await logout();
  await page.goto("/account");
  await login(email, password);
  await expect(nickname).toHaveValue("紫藤花开");
  await expect(page.getByText("恢复默认")).toHaveCount(0);
  await expect.poll(avatarSrc).toBe(original);
});
