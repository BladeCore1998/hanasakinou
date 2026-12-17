import { expect, test } from "@playwright/test";

test.use({screenshot:"off"});

test("分页、随机点歌、收藏、搜索及点歌复制", async ({page,context}, info) => {
  await context.grantPermissions(["clipboard-read","clipboard-write"]);
  await page.setViewportSize({width:390,height:844});
  await page.goto("/songs");
  const rows = page.locator("li.song");
  await expect(rows).toHaveCount(8);
  await expect(page.getByRole("button",{name:"上一页"})).toBeDisabled();
  await page.getByRole("button",{name:"下一页"}).click();
  await expect(page.getByText("Lemon",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"收藏 Lemon"}).click();
  await page.getByRole("button",{name:"随机点歌"}).click();
  const result = page.locator(".pick-copy strong");
  const initial = await result.innerText();
  await page.getByRole("button",{name:"再抽一首"}).click();
  await expect(result).not.toHaveText(initial);
  await page.getByText("复制点歌").click();
  await expect(page.getByText("已复制")).toBeVisible();
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(await result.innerText());
  await page.getByRole("searchbox").fill("YOASOBI");
  await expect(rows).toHaveCount(2);
  await expect(result).toHaveCount(0);
  await page.getByRole("button",{name:"随机点歌"}).click();
  await expect(result).toContainText("YOASOBI");
  await page.screenshot({path:info.outputPath("random.png"),fullPage:true});
  await page.getByRole("searchbox").clear();
  await expect(page.getByText("樱花草")).toBeVisible();
  await expect(page.getByRole("button",{name:"上一页"})).toBeDisabled();
  for (const width of [320,390,1440]) {
    await page.setViewportSize({width,height:900});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({path:info.outputPath("songs-"+width+".png"),fullPage:true});
  }
  await page.goto("/favorites");
  await expect(page.getByText("Lemon")).toBeVisible();
});

test("管理员查询、选用和移除外部封面，修改与删除歌曲，查看角色",async ({page},info)=>{
  await page.goto("/admin");
  await page.locator("#identity").fill("editor");
  await page.locator("#password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button",{name:"登录",exact:true}).click();
  await expect(page.getByRole("button",{name:"用户管理"})).toBeVisible();
  await page.screenshot({path:info.outputPath("manager.png"),fullPage:true});
  await page.getByText("用户管理").click();
  await expect(page.getByText("当前账号")).toBeVisible();
  await page.getByText("歌单管理").click();
  await page.getByRole("button",{name:"编辑 夕日坂"}).click();
  await page.route("**/api/v1/admin/covers?*",route=>route.fulfill({json:[
    {id:"00ad9ca0-651e-49c9-a6bb-7af7860d94ed",album:"测试专辑",year:"2024"}
  ]}));
  await page.route("https://coverartarchive.org/**",route=>route.fulfill({path:"public/wisteria/covers.webp",contentType:"image/webp"}));
  await page.getByLabel("标题").fill("夕日坂 新版");
  await page.getByText("获取封面").click();
  await page.getByRole("button",{name:/测试专辑/}).click();
  await page.getByText("保存修改").click();
  await expect(page.getByText("修改已保存")).toBeVisible();
  await page.goto("/songs");
  const row=page.locator("li.song").filter({hasText:"夕日坂 新版"});
  await expect(row.locator(".cover img")).toHaveAttribute("src",/front-250/);
  await page.unroute("https://coverartarchive.org/**");
  await page.route("https://coverartarchive.org/**",route=>route.fulfill({status:404}));
  await page.reload();
  await expect(row.locator(".cover")).toBeVisible();
  await expect(row.locator(".cover img")).toHaveCount(0);
  await page.goto("/admin");
  await page.getByRole("button",{name:"编辑 夕日坂 新版"}).click();
  await page.getByText("改用插画").click();
  await page.getByText("保存修改").click();
  await expect(page.getByText("修改已保存")).toBeVisible();
  page.once("dialog",dialog=>dialog.accept());
  await page.getByRole("button",{name:"删除 夕日坂 新版"}).click();
  await expect(page.getByText("已删除《夕日坂 新版》")).toBeVisible();
  await page.goto("/songs");
  await expect(page.getByText("晴天",{exact:true})).toBeVisible();
  await expect(row).toHaveCount(0);
});
