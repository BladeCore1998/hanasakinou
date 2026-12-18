import { expect, test } from "@playwright/test";

test("登录请求可等待一分钟，超时后提示确认结果且不自动重发", async ({ page }) => {
  await page.clock.install();
  let requests = 0;
  await page.route("**/api/v1/login", () => {
    // 保持请求未完成，直到前端主动中止。
    requests++;
  });
  await page.goto("/account");
  await page.locator("#identity").fill("timeout_test");
  await page.locator("#password").fill("timeout_test");
  const login = page.getByRole("button", { name: "登录", exact: true });
  await login.click();
  await expect.poll(() => requests).toBe(1);
  await page.clock.fastForward(55_000);
  await expect(login).toBeDisabled();
  await page.clock.fastForward(5_000);
  await expect(page.getByText("请求超时，请先确认操作结果再重试")).toBeVisible();
  await expect(login).toBeEnabled();
  expect(requests).toBe(1);
});
