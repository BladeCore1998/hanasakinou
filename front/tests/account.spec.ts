import { expect, test } from "@playwright/test";

for (const mode of ["邮箱注册", "忘记密码？"]) {
  test(mode + "更换邮箱后清空旧验证码并允许重新发送", async ({page}) => {
    await page.goto("/account");
    await page.getByRole("button",{name:mode}).click();
    const address=page.locator("#identity");
    const send=page.locator(".code-line button");
    await address.fill("mistyped@example.com");
    await send.click();
    await expect(send).toContainText("秒后重发");
    await page.locator("#code").fill("1234");
    await address.fill("corrected@example.com");
    await expect(page.locator("#code")).toHaveValue("");
    await expect(page.locator(".auth-form [role=status]")).toHaveCount(0);
    await expect(send).toBeEnabled();
    await send.click();
    await expect(send).toContainText("秒后重发");
  });
}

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

test("管理员发布、前台读取和退出", async ({ page }) => {
  await page.goto("/admin");
  await page.getByLabel("账号").fill("editor");
  await page.getByLabel("密码").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByText(/日程|直播日期/)).toHaveCount(0);
  await page.getByRole("button",{name:"新增歌曲"}).click();
  await page.getByLabel("标题").fill("测试歌曲");
  await expect(page.getByLabel("歌曲编号")).toHaveCount(0);
  const slider = page.getByRole("slider",{name:"拖动调整排序"});
  await slider.press("ArrowLeft");
  await expect(page.getByRole("spinbutton")).toHaveValue("99");
  await page.getByRole("spinbutton").fill("120");
  await expect(slider).toHaveValue("120");
  await page.getByLabel("歌手").fill("花咲浓Official");
  await page.getByLabel("语言").fill("中文");
  await page.getByLabel("备用插画").selectOption({label:"春蝶"});
  await page.getByRole("button", { name: /发\s*布/ }).click();
  await expect(page.getByText("发布成功")).toBeVisible();
  await page.goto("/songs");
  await page.getByRole("searchbox").fill("测试歌曲");
  await expect(page.getByText("测试歌曲")).toBeVisible();
  await expect(page.getByRole("button", { name: /收藏/ })).toHaveCount(0);
  await page.getByRole("link", { name: /我的账号/ }).click();
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page.getByRole("button", { name: "登录", exact: true })).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByLabel("账号")).toBeVisible();
  await expect(page.getByLabel("标题")).toHaveCount(0);
});
