import { expect, test } from "@playwright/test";

test.use({screenshot:"off"});

test("旧页面保存不能覆盖新歌名或重新发布已撤回的歌曲", async ({page,context}) => {
  await page.goto("/admin");
  await page.locator("#identity").fill("editor");
  await page.locator("#password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button",{name:"登录",exact:true}).click();
  await page.getByText("新增歌曲").click();
  await page.getByLabel("标题").fill("双页测试");
  await page.getByLabel("歌手",{exact:true}).fill("原歌手");
  await page.getByLabel("语言").fill("中文");
  await page.getByRole("button",{name:"发布",exact:true}).click();
  await expect(page.getByText("发布成功")).toBeVisible();
  const stale=await context.newPage();
  for (const title of ["双页测试","双页新版"]) {
    for (const tab of [page,stale]) {
      await tab.goto("/admin");
      await tab.getByRole("searchbox").fill(title);
      await expect(tab.getByRole("button",{name:"编辑 "+title})).toBeVisible();
    }
    await stale.getByRole("button",{name:"编辑 "+title}).click();
    await stale.getByLabel("歌手",{exact:true}).fill("旧页修改");
    if (title==="双页测试") {
      await page.getByRole("button",{name:"编辑 "+title}).click();
      await page.getByLabel("标题").fill("双页新版");
      await page.getByText("保存修改").click();
      await expect(page.getByText("修改已保存")).toBeVisible();
    } else {
      page.once("dialog",d=>d.accept());
      await page.getByRole("button",{name:"撤回草稿 "+title}).click();
      await expect(page.getByText("《双页新版》已撤回草稿")).toBeVisible();
    }
    await stale.getByText("保存修改").click();
    await expect(stale.locator(".song-editor").getByRole("alert")).toContainText("已变更");
    await expect(stale.getByLabel("歌手",{exact:true})).toHaveValue("旧页修改");
    await page.reload();
    await page.getByRole("searchbox").fill("双页新版");
    await expect(page.locator(".managed-song")).toContainText("原歌手");
  }
  await expect(page.getByRole("button",{name:"发布 双页新版",exact:true})).toBeVisible();
  page.once("dialog",d=>d.accept());
  await page.getByRole("button",{name:"删除 双页新版"}).click();
  await expect(page.getByText("已删除《双页新版》")).toBeVisible();
});

test("分页、随机点歌、搜索及点歌复制", async ({page,context}, info) => {
  await context.grantPermissions(["clipboard-read","clipboard-write"]);
  await page.setViewportSize({width:390,height:844});
  await page.goto("/songs");
  const rows = page.locator("li.song");
  await expect(rows).toHaveCount(8);
  await expect(page.getByRole("button",{name:"上一页"})).toBeDisabled();
  await page.getByRole("button",{name:"下一页"}).click();
  await expect(page.getByText("Lemon",{exact:true})).toBeVisible();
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
});

test("管理员查询、选用和移除封面，修改与删除歌曲，查看角色",async ({page},info)=>{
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
  const queries: URLSearchParams[] = [];
  await page.route("**/api/v1/admin/covers?*",route=>{
    const query = new URL(route.request().url()).searchParams;
    queries.push(query);
    const track = {title:"夕日坂 新版",artist:"原唱",year:"2024"};
    const qq = {...track,source:"qq",id:"qq:000MkMni19ClKG",album:"测试专辑",image:"/api/v1/admin/covers/qq/000MkMni19ClKG"};
    return route.fulfill({json:query.get("source")==="qq" ? [qq] : [
      qq,
      {...track,source:"netease",id:"netease:123",album:"国内专辑",image:"https://p2.music.126.net/example/123.jpg"},
      {...track,source:"deezer",id:"deezer:456",album:"国际专辑",image:"https://cdn-images.dzcdn.net/example.jpg"},
    ]});
  });
  await page.route(/^https:\/\/(p2\.music\.126\.net|cdn-images\.dzcdn\.net)\//,route=>route.fulfill({
    path:"public/wisteria/covers.webp",contentType:"image/webp",headers:{"Access-Control-Allow-Origin":"*"},
  }));
  await page.route("**/api/v1/admin/covers/qq/*",route=>route.fulfill({path:"public/wisteria/covers.webp",contentType:"image/webp"}));
  await expect(page.getByLabel("封面来源").locator("option")).toHaveText([
    "全部来源","国内 · QQ 音乐","国内 · 网易云音乐","国际 · Deezer",
  ]);
  await page.getByLabel("歌手",{exact:true}).clear();
  await page.getByLabel("标题").fill("  ");
  await expect(page.getByRole("button",{name:"获取封面"})).toBeDisabled();
  await page.getByLabel("标题").fill("夕日坂 新版");
  await page.getByRole("button",{name:"获取封面"}).click();
  await expect(page.locator(".art-options button")).toHaveCount(3);
  const domestic = page.getByRole("button",{name:/国内专辑/});
  await domestic.click();
  await expect(page.getByLabel("歌手",{exact:true})).toHaveValue("原唱");
  await page.getByLabel("歌手",{exact:true}).fill("翻唱者");
  await expect(domestic).toHaveAttribute("aria-pressed","true");
  await expect(page.getByRole("button",{name:/测试专辑/})).toBeVisible();
  expect(queries.map(q=>q.get("source"))).toEqual(["all"]);
  expect(queries.every(q=>!q.has("artist") && q.get("title")==="夕日坂 新版")).toBe(true);
  await page.getByText("保存修改").click();
  await expect(page.getByText("修改已保存")).toBeVisible();
  await page.goto("/songs");
  const row=page.locator("li.song").filter({hasText:"夕日坂 新版"});
  await expect(row.locator(".cover img")).toHaveAttribute("src",/\/cover\/[0-9a-f]{64}$/);
  await expect(row).toContainText("翻唱者");
  await page.goto("/admin");
  await page.getByRole("button",{name:"编辑 夕日坂 新版"}).click();
  await page.getByLabel("歌手",{exact:true}).clear();
  await page.getByLabel("封面来源").selectOption("qq");
  await expect(page.getByLabel("歌手",{exact:true})).toHaveValue("原唱");
  await page.getByLabel("歌手",{exact:true}).fill("另一个歌手");
  await page.getByRole("button",{name:/测试专辑/}).click();
  await expect(page.getByLabel("歌手",{exact:true})).toHaveValue("原唱");
  expect(queries).toHaveLength(2);
  expect(queries[1].get("source")).toBe("qq");
  expect(queries[1].has("artist")).toBe(false);
  await page.getByLabel("歌手",{exact:true}).fill("翻唱歌手");
  await expect(page.locator(".art-tools .cover img")).toHaveAttribute("src",/^data:image\/png/);
  await page.getByText("保存修改").click();
  await expect(page.getByText("修改已保存")).toBeVisible();
  await page.goto("/songs");
  await expect(row.locator(".cover img")).toHaveAttribute("src",/\/cover\/[0-9a-f]{64}$/);
  await page.route("**/api/v1/songs/*/cover/*",route=>route.fulfill({status:404}));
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

test("拖动歌单行后保存排序，键盘也可以调回", async ({page}, info)=>{
  await page.goto("/admin");
  await page.locator("#identity").fill("editor");
  await page.locator("#password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button",{name:"登录",exact:true}).click();
  const summer = page.getByRole("button",{name:"调整排序 晴天"});
  const night = page.getByRole("button",{name:"调整排序 夜に駆ける"});
  await summer.dragTo(night);
  await expect(page.getByText("排序已保存")).toBeVisible();
  await expect(page.locator(".managed-song strong").nth(1)).toHaveText("晴天");
  await page.reload();
  await expect(page.locator(".managed-song").nth(1)).toContainText("排序 2");
  await expect(page.locator(".managed-song strong").nth(1)).toHaveText("晴天");
  await page.setViewportSize({width:375,height:844});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(375);
  await page.screenshot({path:info.outputPath("drag-mobile.png"),fullPage:true});
  await page.goto("/songs");
  await expect(page.locator("li.song").nth(1)).toContainText("晴天");
  await page.goto("/admin");
  await summer.press("ArrowDown");
  await expect(page.locator(".managed-song strong").nth(2)).toHaveText("晴天");
});
