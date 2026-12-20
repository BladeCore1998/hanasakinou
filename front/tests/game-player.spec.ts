import { test, expect } from "@playwright/test";

test("账号 SDK 隔离预览、授权资料、同步进度并保护云存档",async({page,context},info)=>{
  test.setTimeout(60000);
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await page.goto("/account");
  await page.locator("#identity").fill("editor");
  await page.locator("#password").fill(process.env.E2E_PASSWORD!);
  await button("登录").click();
  await expect(page.getByText("退出登录")).toBeVisible();
  const html=`<!doctype html><meta charset="utf-8"><script src="./hana-sdk.js"></script>
  <button onclick="show(HanaGame.getProfile())">资料</button>
  <button onclick="show(HanaGame.saveCloud({level:7}))">保存</button>
  <button onclick="show(HanaGame.loadCloud())">读取</button>
  <button onclick="show(HanaGame.addStat('coins', 3))">拾取</button>
  <button onclick="show(HanaGame.stats())">统计</button>
  <button onclick="show(HanaGame.setAchievementProgress('reach', 50, '半途', '抵达山顶'))">半程</button>
  <button onclick="show(HanaGame.setAchievementProgress('reach', 100))">完成</button>
  <button onclick="show(HanaGame.playTime())">时间</button><output></output>
  <script>
    async function show(task) {
      const output=document.querySelector("output");
      try {
        const result=await task;
        if (result?.avatar) {
          const image = new Image();
          image.src=result.avatar;
          await image.decode();
          result.avatar=image.naturalWidth;
        }
        output.textContent=JSON.stringify(result)
      }
      catch(e){output.textContent=e.message}
    }
  </script>`;
  const title="云端远足";
  const card=page.getByRole("article").filter({hasText:title});
  await page.goto("/games");
  await button("投稿游戏").click();
  await page.getByLabel("游戏名称").fill(title);
  await page.getByLabel("HTML 或 ZIP").setInputFiles({name:"test.html",mimeType:"text/html",buffer:Buffer.from(html)});
  await page.getByRole("checkbox").check();
  await button("上传并保存草稿").click();
  await card.getByText("预览").click();
  const game=page.frameLocator(".gh-player iframe");
  await expect(page.locator(".gh-toolbar")).toContainText("预览");
  await expect(button("分享")).toHaveCount(0);
  const click=(label:string)=>game.getByRole("button",{name:label,exact:true}).click();
  const result=game.locator("output");
  await click("保存");
  await expect(result).toContainText("已发布");
  await click("资料");
  await expect(result).toHaveText("null");
  await page.getByText("大厅",{exact:true}).click();
  await button("我的投稿").click();
  await card.getByRole("button",{name:"提交审核",exact:true}).click();
  await expect(page.getByRole("status")).toContainText("已提交审核");
  await button("投稿审核").click();
  await card.getByText("通过并发布").click();
  await expect(card).toHaveCount(0);
  await button("全部游戏").click();
  await card.getByText("开始游戏").click();

  let profileRequests=0;
  page.on("request",r=>{ if (r.url().includes("/profile?")) profileRequests++; });
  await click("资料");
  await expect(page.getByRole("dialog")).toContainText(title);
  await button("拒绝").click();
  await expect(result).toHaveText("null");
  expect(profileRequests).toBe(0);
  await button("重新加载游戏").click();
  await click("资料");
  await page.screenshot({path:info.outputPath("consent.png")});
  await button("允许本次使用").click();
  await expect(result).toContainText("nickname");
  const profile=JSON.parse((await result.textContent())!);
  expect(Object.keys(profile).sort()).toEqual(["avatar","nickname"]);
  expect(profile.avatar).toBeGreaterThan(0);
  expect(profileRequests).toBe(1);
  await click("读取");
  await expect(result).toHaveText("null");
  await click("保存");
  await expect(result).toContainText('"revision":1');
  await click("拾取");
  await expect(result).toHaveText('{"value":3}');
  await click("半程");
  await expect(result).toContainText('"progress":50');
  const settled=page.waitForResponse("**/play-time");
  await page.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
  expect((await settled).request().postDataJSON().action).toBe("stop");
  const resumed=page.waitForResponse("**/play-time");
  await page.evaluate(()=>window.dispatchEvent(new Event("pageshow")));
  expect((await resumed).request().postDataJSON().action).toBe("start");
  await button("我的成就").click();
  await expect(page.getByRole("progressbar",{name:"半途"})).toHaveAttribute("value","50");
  await expect(page.getByRole("dialog")).toContainText("云存档");
  await page.getByText("游戏统计",{exact:true}).click();
  await expect(page.getByRole("dialog").getByText("coins")).toBeVisible();
  await page.setViewportSize({width:375,height:800});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(375);
  await page.screenshot({path:info.outputPath("progress.png")});
  await button("关闭").click();

  const next=await context.newPage();
  await next.goto(page.url());
  const other=next.frameLocator(".gh-player iframe");
  await other.getByText("读取").click();
  await expect(other.locator("output")).toHaveText('{"level":7}');
  await other.getByText("统计").click();
  await expect(other.locator("output")).toHaveText('{"coins":3}');
  await other.getByText("保存").click();
  await expect(other.locator("output")).toContainText('"revision":2');
  await next.close();
  await click("保存");
  await expect(result).toContainText("重新读取");
  await click("读取");
  await expect(result).toHaveText('{"level":7}');
  await click("保存");
  await expect(result).toContainText('"revision":3');
  await click("完成");
  await expect(result).toContainText('"newlyUnlocked":true');
  await expect(page.getByRole("status")).toContainText("半途");
  await expect.poll(async()=>{ await click("时间"); return Number(await result.textContent()); }).toBeGreaterThan(0);
  await page.getByText("大厅",{exact:true}).click();
  await button("上架管理").click();
  page.once("dialog",dialog=>void dialog.accept());
  await card.getByText("下架").click();
  await expect(card.getByText("重新上线")).toBeVisible();
});
