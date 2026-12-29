import { expect, test } from "@playwright/test";
import { looks, site, tree } from "../lib/content";

const liveUrl = "https://live.bilibili.com/21345204";

test("全站访问量按前台页面记录，排序和后台不计入", async ({ page }) => {
  let visits = 0;
  await page.route("**/api/v1/visits", route => {
    expect(route.request().method()).toBe("POST");
    visits++;
    return route.fulfill({json:{recorded:true}});
  });
  await page.goto("/");
  const footer = page.locator("footer");
  await expect.poll(() => visits).toBe(1);
  await expect(footer).not.toContainText("访问");
  await page.getByRole("navigation", { name: "花庭导览" }).getByRole("link", { name: /小游戏厅/ }).click();
  await expect.poll(() => visits).toBe(2);
  await page.getByRole("button", {name:"最热门"}).click();
  await page.getByRole("button", {name:"最新"}).click();
  await page.reload();
  await expect.poll(() => visits).toBe(3);
  await expect(footer).not.toContainText("访问");
  await page.goto("/admin");
  await expect(page.getByRole("link", { name: "返回首页" })).toBeVisible();
  expect(visits).toBe(3);
});

for (const [width, height] of [[1440, 950], [390, 844], [768, 1024]]) {
  test("首页布局 " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: site.name })).toBeVisible();
    await expect(page).toHaveTitle(/花咲浓Official/);
    await expect(page.locator("h1")).toHaveText("花咲浓Official");
    await expect(page.getByRole("heading", { name: "直播日程" })).toBeVisible();
    await expect(page.locator(".nou-strand").first()).toBeVisible();
    const entries = page.getByRole("navigation", { name: "首页入口" });
    await expect(entries.getByRole("link")).toHaveText(["直播间", "B 站空间", "歌单", "小游戏", "关于我"]);
    await expect(entries.getByRole("link", { name: "歌单" })).toHaveAttribute("href", "/songs");
    await expect(entries.getByRole("link", { name: "小游戏" })).toHaveAttribute("href", "/games");
    await expect(entries.getByRole("link", { name: "关于我" })).toHaveAttribute("href", "/about");
    for (const live of await page.getByRole("link", { name: /直播间/ }).all()) {
      await expect(live).toHaveAttribute("href", liveUrl);
      await expect(live).toHaveAttribute("target", "_blank");
    }
    await expect(page.locator("header nav a")).toHaveText(["首页", "歌单", "小游戏", "关于我"]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect.poll(() => page.locator(".nou-strand").first().evaluate(el =>
      getComputedStyle(el).opacity)).toBe("1");
    await page.screenshot({ path: testInfo.outputPath("home-" + width + ".png"), fullPage: true, animations: "disabled" });
  });
}

test("首页花架挂出整张歌单，能翻页、点歌、复制和浇水抽歌", async ({ page, context }, testInfo) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 844 });
  const loaded = page.waitForResponse("**/api/v1/catalog");
  await page.goto("/");
  const { songs } = await (await loaded).json() as { songs: { title: string; artist: string }[] };
  const strands = page.locator(".nou-strand");
  await expect(strands.first()).toBeVisible();

  // 每架挂几首，一架架翻过去，整张歌单都出现过。
  const next = page.getByRole("button", { name: "看后面的歌" });
  const count = page.locator(".nou-turn b");
  const total = Number((await count.innerText()).split("/")[1]);
  expect(total).toBeGreaterThan(1);
  const seen = new Set<string>();
  for (let turn = 1; turn <= total; turn++) {
    await expect(count).toHaveText(turn + "/" + total);
    await expect(page.locator(".nou-strands > div")).toHaveCount(1);
    for (const strand of await strands.all()) seen.add((await strand.getAttribute("aria-label"))!);
    await next.click();
  }
  expect([...seen].sort()).toEqual([...new Set(songs.map(song => "点歌 " + song.title + "，" + song.artist))].sort());
  await expect(count).toHaveText("1/" + total);
  await page.keyboard.press("ArrowLeft");
  await expect(count).toHaveText(total + "/" + total);
  await page.keyboard.press("ArrowRight");
  await expect(count).toHaveText("1/" + total);
  await expect(page.locator(".nou-strands > div")).toHaveCount(1);

  await strands.nth(1).click();
  const result = page.locator(".nou-tag strong");
  const [title, artist] = (await strands.nth(1).getAttribute("aria-label"))!.slice(3).split("，");
  await expect(result).toHaveText("点歌 " + title + " - " + artist);
  await page.getByRole("button", { name: "复制点歌" }).click();
  await expect(page.getByRole("button", { name: "已复制" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("点歌 " + title + " - " + artist);
  await page.screenshot({ path: testInfo.outputPath("picked.png") });

  await page.getByRole("button", { name: "再浇一次" }).click();
  await expect(result).not.toHaveText("点歌 " + title + " - " + artist);
  await expect(page.locator(".nou-strand[data-picked]")).toHaveCount(1);
  await page.getByRole("button", { name: "关闭点歌结果" }).click();
  await expect(result).toBeHidden();
  await expect(page.locator(".nou-strand[data-picked]")).toHaveCount(0);
});

test("过长的歌名在花架上收短，吊牌给出全名", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const title = "那些年我们一起听过的歌后来都去了哪里呢".repeat(3);
  const song = {
    id: "long", title, artist: "很长很长很长很长的乐队名字", language: "中文", position: 1, pinned: false,
    published: true, cover_hash: null, cover: 1, demo: false, release_id: null,
  };
  await page.route("**/api/v1/catalog", route => route.fulfill({ json: { songs: [song] } }));
  await page.goto("/");
  const strand = page.getByRole("button", { name: "点歌 " + title });
  await expect(strand).toHaveText(/^那些年.*….*…$/);
  await strand.click();
  await expect(page.locator(".nou-tag strong")).toHaveText("点歌 " + title + " - " + song.artist);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("系统设为减少动态效果时，花架直接换页，浇水直接出结果", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  // 按钮变色的过渡不算
  const moving = () => page.getByRole("main").evaluate(element =>
    element.getAnimations({ subtree: true }).filter(animation => !(animation instanceof CSSTransition)).length);
  await expect(page.locator(".nou-strand").first()).toBeVisible();
  expect(await moving()).toBe(0);
  await page.getByRole("button", { name: "看后面的歌" }).click();
  await expect(page.locator(".nou-turn b")).toHaveText(/^2\//);
  await expect(page.locator(".nou-strands > div")).toHaveCount(1);
  expect(await moving()).toBe(0);
  await page.getByRole("button", { name: "浇水点歌" }).click();
  await expect(page.getByText("今天就听这首")).toBeVisible();
  expect(await moving()).toBe(0);
});

test("手机上的四身衣服一次看一身，点小花或滑动切换", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const dots = page.getByRole("group", { name: "选择服装" }).getByRole("button");
  await expect(dots).toHaveCount(looks.length);
  await expect(dots.first()).toHaveAttribute("aria-pressed", "true");
  const last = page.locator(".nou-looks li").last();
  await expect(last).not.toBeInViewport({ ratio: 0.5 });
  await dots.last().click();
  await expect(last).toBeInViewport({ ratio: 0.5 });
  await expect(dots.last()).toHaveAttribute("aria-pressed", "true");
  await expect(dots.first()).toHaveAttribute("aria-pressed", "false");

  // 用手指滑回去，小花跟着变。
  await page.locator(".nou-looks ul").evaluate(rail => rail.scrollTo({ left: 0, behavior: "instant" }));
  await expect(dots.first()).toHaveAttribute("aria-pressed", "true");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(dots.first()).toBeHidden();
  for (const look of await page.locator(".nou-looks li").all()) await expect(look).toBeVisible();
});

for (const [time, status, day] of [
  ["2026-12-28T20:00:00+08:00", "今天周一，小树定休。明天下午两点再来。", "周一"],
  ["2026-12-29T09:30:00+08:00", "今天周二，平时下午两点开播。", "周二"],
  ["2026-12-30T18:00:00+08:00", "今天周三，下午场收了，平时晚上九点再开。", "周三"],
  ["2027-01-03T23:59:00+08:00", "今天周日，平时这会儿正在播，进去看看。", "周日"],
]) {
  test("首页按北京时间说明开门时段 " + day, async ({ page }) => {
    await page.clock.setFixedTime(new Date(time));
    await page.goto("/");
    await expect(page.getByText(status)).toBeVisible();
    await expect(page.locator(".nou-noren [aria-current]")).toHaveText(new RegExp("^" + day));
  });
}

test("首页列出最热门的五款小游戏，读取失败时保留大厅入口", async ({ page }) => {
  const url = "**/api/v1/games?*";
  const items = Array.from({ length: 7 }, (_, index) => ({
    id: "g" + index, version: String(index), version_number: 1, title: "游戏" + index, description: "", reason: "",
    state: "approved", created: 1, live: true, author_nickname: null, play_count: 1200 - index,
    cover_url: index ? "/spring.webp" : null,
  }));
  await page.route(url, route => {
    expect(new URL(route.request().url()).searchParams.get("sort")).toBe("popular");
    return route.fulfill({ json: { page: 1, size: 9, total: 12, items } });
  });
  await page.goto("/");
  const cards = page.locator(".nou-games a[href^='/games?game=']");
  await expect(cards).toHaveCount(5);
  await expect(cards.first()).toHaveAttribute("href", "/games?game=g0");
  await expect(cards.first()).toContainText("1,200 次游玩");
  await expect(cards.first().locator("img")).toHaveAttribute("src", "/nou/game-cover.webp");
  await expect(page.getByText("12 款社区作品")).toBeVisible();

  await page.unroute(url);
  await page.route(url, route => route.fulfill({ status: 503, json: { detail: "unavailable" } }));
  await page.reload();
  await expect(page.locator(".nou-games [aria-busy]")).toHaveCount(0);
  await expect(cards).toHaveCount(0);
  await expect(page.getByRole("link", { name: "去大厅看全部" })).toHaveAttribute("href", "/games");
});

test("新版三种外观随页面切换和刷新保留，指示当前页面", async ({ page }) => {
  await page.goto("/");
  const frame = page.locator(".crystal-site");
  await expect(frame).toHaveAttribute("data-theme", "day");
  const picker = page.getByRole("button", { name: /切换外观/ });
  await picker.click();
  await page.getByRole("button", { name: "星夜" }).click();
  for (const [path, current] of [["/", "首页"], ["/songs", "歌单"], ["/games", "小游戏"], ["/about", "关于我"], ["/account"]]) {
    await page.goto(path);
    await expect(frame).toHaveAttribute("data-theme", "night");
    const active = page.locator(".site-header nav a[aria-current]");
    await expect(active).toHaveText(current ? [current] : []);
    if (current) await expect(active).toHaveCSS("color", "rgb(247, 200, 226)");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await picker.click();
  await page.getByRole("button", { name: "花笺" }).click();
  await page.getByRole("button", { name: "主导航" }).click();
  await page.getByRole("navigation", { name: "主导航" }).getByText("关于我").click();
  await expect(page.locator(".nou-portrait img")).toHaveAttribute("src", "/nou/portrait-2026.webp");
  await page.reload();
  await expect(frame).toHaveAttribute("data-theme", "pink");
  await picker.click();
  await page.getByRole("button", { name: "珠光" }).click();
  await expect(frame).toHaveAttribute("data-theme", "day");
});

test("关于我年轮在三种外观的桌面和手机上均清晰可见", async ({ page }, testInfo) => {
  await page.goto("/about");
  const rings = page.locator(".nou-rings");
  const portrait = page.locator(".nou-portrait img");
  const memory = rings.locator(".nou-memory");
  const drawing = memory.locator("svg");
  for (const [theme, name] of [["day", "珠光"], ["night", "星夜"], ["pink", "花笺"]]) {
    if (theme !== "day") {
      await page.getByRole("button", { name: /切换外观/ }).click();
      await page.getByRole("button", { name, exact: true }).click();
    }
    await expect(page.locator(".crystal-site")).toHaveAttribute("data-theme", theme);
    for (const [width, height] of [[1440, 950], [390, 844]]) {
      await test.step(name + " · " + width, async () => {
        await page.setViewportSize({ width, height });
        await expect(page.getByRole("heading", { name: "关于我", exact: true })).toBeVisible();
        await expect(portrait).toBeVisible();
        await expect(portrait).toHaveAttribute("src", "/nou/portrait-2026.webp");
        await portrait.evaluate(img => (img as HTMLImageElement).decode());
        await expect(rings.getByRole("heading", { name: "年轮", exact: true })).toBeVisible();
        await expect(rings.locator("ol time")).toHaveText(tree.rings.map(ring => ring.date));
        await expect(rings.locator("ol li")).toContainText(tree.rings.map(ring => ring.text));
        await expect(rings.locator("svg")).toHaveCount(1);
        await expect(drawing).toBeVisible();
        await expect(drawing).toHaveAttribute("fill", "none");
        await expect(drawing.locator("circle")).toHaveCount(tree.rings.length);
        await expect(drawing.locator("text")).toHaveText(tree.rings.map(ring => ring.tag));
        const fills = await drawing.locator("path").evaluateAll(paths => paths.map(path => getComputedStyle(path).fill));
        expect(fills.length).toBeGreaterThanOrEqual(tree.rings.length);
        expect(new Set(fills)).toEqual(new Set(["none"]));
        await memory.evaluate(async el => {
          const image = new Image();
          const style = getComputedStyle(el, "::before");
          const src = style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/)?.[1];
          if (!src?.endsWith("/nou/tree.webp") || style.content === "none" || style.display === "none") {
            throw new Error("年轮插画未显示");
          }
          image.src = src;
          await Promise.all([image.decode(), document.fonts.ready]);
        });
        // 装饰图层可能不响应指针，除命中测试外还要核对文字与插图的实际边界。
        const obscured = await rings.evaluate(section => {
          const art = section.querySelector(".nou-memory")!;
          return [...section.querySelectorAll("h2, ol time")].filter(label => {
            label.scrollIntoView({ block: "center", behavior: "instant" });
            const range = document.createRange();
            range.selectNodeContents(label);
            const text = range.getBoundingClientRect(), picture = art.getBoundingClientRect();
            const overlap = text.left < picture.right && text.right > picture.left
              && text.top < picture.bottom && text.bottom > picture.top;
            const hit = document.elementFromPoint(text.x + text.width / 2, text.y + text.height / 2);
            return overlap || !label.contains(hit) || !label.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
          }).map(label => label.textContent);
        });
        expect(obscured).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        await rings.screenshot({ path: testInfo.outputPath("about-rings-" + theme + "-" + width + ".png"), animations: "disabled" });
      });
    }
  }
});

test("正在翻页时连续浇水，同一列只出现一组歌名和歌手", async ({ page }) => {
  const songs = Array.from({length: 40}, (_, i) => ({
    id: "flower-" + i, title: "花开" + i, artist: "春日", language: "中文",
    position: i, pinned: false, published: true, cover_hash: null, cover: 1, demo: false, release_id: null,
  }));
  await page.route("**/api/v1/catalog", route => route.fulfill({json:{songs}}));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator(".nou-strand").first()).toBeVisible();
  const samples = await page.locator(".nou-hero").evaluate(async (hero, titles) => {
    const button = (selector: string) => hero.querySelector<HTMLButtonElement>(selector)!;
    button(".nou-next").click();
    const active = [...hero.querySelectorAll(".nou-strands > div:last-child .nou-strand")];
    const target = titles.findIndex(title => !active.some(el => el.getAttribute("aria-label") === "点歌 " + title + "，春日"));
    // 固定这次抽签落在另一架，其他随机数仍交给页面。
    const original = Math.random;
    Math.random = () => { Math.random = original; return (target + 0.5) / titles.length; };
    try {
      button(".nou-soil .nou-water").click();
      button(".butterfly").click();
    } finally { Math.random = original; }
    let frames = 0;
    while (hero.querySelector(".nou-strands[aria-busy=true]")) {
      const visible = [...hero.querySelectorAll<HTMLElement>(".nou-strand")].filter(el => el.getClientRects().length);
      if (new Set(visible.map(el => el.style.left)).size !== visible.length) throw new Error("浇水时同列叠字");
      frames++;
      await new Promise(requestAnimationFrame);
    }
    return {frames, title: titles[target]};
  }, songs.map(song => song.title));
  expect(samples.frames).toBeGreaterThan(0);
  await expect(page.locator(".nou-tag strong")).toHaveText("点歌 " + samples.title + " - 春日");
  await expect(page.locator(".nou-strands > div")).toHaveCount(1);
  await expect(page.locator(".nou-strand[data-picked]")).toHaveCount(1);
});

test("页脚能回到旧版并记住选择，也能换回新版", async ({ page }) => {
  const header = page.locator(".site-header");
  await page.goto("/songs");
  await expect(header).toHaveClass(/nou-header/);
  await page.getByRole("button", { name: "回到旧版" }).click();
  await expect(header).not.toHaveClass(/nou-header/);
  await expect(page).toHaveURL("/songs");
  await expect(page.locator("header nav a[aria-current]")).toHaveText("歌单");
  await expect(page.locator("li.song").first()).toBeVisible();

  // 站内跳转、重新打开都留在旧版，地址不变。
  await page.getByRole("link", { name: "首页", exact: true }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("navigation", { name: "首页入口" }).getByRole("link")).toHaveCount(3);
  await page.getByRole("link", { name: "关于我" }).click();
  await expect(page).toHaveURL("/about");
  await expect(page.getByRole("heading", { name: site.name, exact: true })).toBeVisible();
  await page.goto("/games");
  await expect(page.getByRole("heading", { name: "小游戏大厅" })).toBeVisible();
  await expect(header).toHaveCSS("background-image", /wisteria\/header\.webp/);

  await page.getByRole("button", { name: "换到新版" }).click();
  await expect(header).toHaveClass(/nou-header/);
  await page.goto("/");
  await expect(page.locator(".nou-strand").first()).toBeVisible();
});

test.describe("旧版", () => {
  test.beforeEach(({ context, baseURL }) => context.addCookies([{ name: "skin", value: "classic", url: baseURL! }]));

  for (const [width, height] of [[1440, 950], [390, 844], [768, 1024]]) {
    test("旧版首页布局 " + width, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await expect(page.getByRole("heading", { name: site.name })).toBeVisible();
      await expect(page).toHaveTitle(/花咲浓Official/);
      await expect(page.locator("h1")).toHaveText("花咲浓Official");
      await expect(page.getByText(/直播日程|虚拟主播/)).toHaveCount(0);
      const cards = page.getByRole("navigation", { name: "首页入口" });
      await expect(cards.getByRole("link")).toHaveCount(3);
      await expect(cards.getByRole("link", { name: /歌单/ })).toHaveAttribute("href", "/songs");
      await expect(cards.getByRole("link", { name: /小游戏/ })).toHaveAttribute("href", "/games");
      const live = cards.getByRole("link", { name: /直播间/ });
      await expect(live).toHaveAttribute("href", liveUrl);
      await expect(live).toHaveAttribute("target", "_blank");
      await expect(page.locator("header nav a")).toHaveText(["首页", "歌单", "小游戏"]);
      await expect(page.getByRole("link", {name: "关于我"})).toHaveAttribute("href","/about");
      await expect(page.locator("main .song")).toHaveCount(0);
      await expect(page.getByText("樱花草")).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({ path: testInfo.outputPath("classic-home-" + width + ".png"), fullPage: true, animations: "disabled" });
    });
  }

  test("旧版首页背景动效遵循系统减少动态效果设置", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    const main = page.getByRole("main");
    await expect(main.getByRole("switch", { name: "背景动效" })).toHaveCount(0);
    await expect.poll(() => main.evaluate(element =>
      element.getAnimations({ subtree: true }).some(animation => animation.effect?.getTiming().iterations === Infinity)
    )).toBe(true);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => main.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
    await expect(main.getByRole("link", { name: /歌单/ })).toBeVisible();
  });

  test("旧版用户页共用导航栏背景图", async ({ page }) => {
    for (const path of ["/", "/songs", "/games", "/about", "/account"]) {
      await page.goto(path);
      const background = await page.locator(".site-header").evaluate(header => getComputedStyle(header).backgroundImage);
      expect(background, path).toContain("/wisteria/header.webp");
    }
  });
});

test("按歌名搜索并显示匹配结果", async ({ page }) => {
  const title = "樱花草";
  await page.goto("/");
  await page.getByRole("navigation", { name: "花庭导览" }).getByRole("link", { name: /紫藤歌单/ }).click();
  await expect(page).toHaveURL(/\/songs$/);
  const search = page.getByRole("searchbox");
  await search.fill("无此歌曲123");
  await expect(page.getByText("没有找到歌曲")).toBeVisible();
  await search.fill(title);
  await expect(page.locator("li.song strong")).toHaveText([title]);
  await page.getByRole("button", { name: "点歌 " + title, exact: true }).click();
  await expect(page.locator(".picked strong")).toContainText("点歌 " + title);
  await expect(page.getByRole("button", { name: /收藏/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "我的收藏" })).toHaveCount(0);
});

test("用户页面与管理入口可访问", async ({ page }) => {
  await page.goto("/admin");
  await page.getByRole("link", { name: "返回首页" }).click();
  await page.goto("/favorites");
  await expect(page).toHaveURL("/songs");
  await page.goto("/schedule");
  await expect(page).toHaveURL("/");
  await page.getByRole("link", { name: "关于我" }).first().click();
  await expect(page).toHaveURL("/about");
  await expect(page.getByRole("heading", { name: "关于我", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "进入直播间" })).toHaveAttribute("href", liveUrl);
});

test("首页入口直达小游戏", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "花庭导览" }).getByRole("link", { name: /小游戏厅/ }).click();
  await expect(page).toHaveURL(/\/games$/);
  await expect(page.getByRole("heading", { name: "小游戏大厅" })).toBeVisible();
});

test("歌单读取失败时，首页和歌单页都能重试", async ({ page }) => {
  const url = "**/api/v1/catalog";
  const fail = () => page.route(url, route => route.fulfill({ status: 503, json: { detail: "unavailable" } }));
  await fail();
  await page.goto("/");
  await expect(page.getByText("歌单没有读到。")).toBeVisible();
  await expect(page.locator(".nou-live")).toHaveAttribute("href", liveUrl);
  await page.unroute(url);
  await page.getByRole("button", { name: "重新加载" }).click();
  await expect(page.locator(".nou-strand").first()).toBeVisible();
  await expect(page.getByText("歌单没有读到。")).toHaveCount(0);

  await fail();
  await page.goto("/songs");
  await expect(page.getByText("重新加载")).toBeVisible();
  await page.unroute(url);
  await page.getByText("重新加载").click();
  await expect(page.getByText("樱花草")).toBeVisible();
});
