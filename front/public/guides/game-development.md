# 小游戏开发指南

用一个 HTML 文件做出《等花开》，在小游戏大厅试玩，再接入 HanaGame SDK，保存进度、解锁成就并发布作品。

## 快速开始

《等花开》是一款反应力小游戏。按下「开始」后，等按钮变成「花开了」再点一下。抢先点击要重来，成功后显示反应时间。

1. 点击「下载示例 HTML」，或把下面的完整代码用 UTF-8 保存为 `index.html`。
2. 登录网站，打开「小游戏大厅 → 投稿游戏 → 选择 HTML 或 ZIP」，选中这个文件。
3. 点击「本地试玩」，无需先填写投稿资料。分别试一次抢先点击和花开后点击，检查结果。

```html
<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>等花开</title>
<style>
  body { margin: 0; background: #f7f1ff; color: #442754;
    font: 18px system-ui; text-align: center; }
  main { padding: 10vh 12px; }
  button { padding: 22px 36px; border: 0; border-radius: 50px;
    background: #704692; color: white; font: inherit;
    cursor: pointer; touch-action: manipulation; }
  button.ready { background: #a72158; }
</style>
<main>
  <h1>等花开</h1>
  <button>开始</button>
  <p role="status">看到「花开了」再点一下</p>
</main>
<script src="./hana-sdk.js"></script>
<script>
  const button = document.querySelector("button")
  const message = document.querySelector("p")
  let timer = null
  let start = null

  button.onclick = async () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
      button.textContent = "重新开始"
      message.textContent = "点早了，再试一次"
      return
    }
    if (start === null) {
      button.textContent = "等一等…"
      message.textContent = "花还没开"
      timer = setTimeout(() => {
        timer = null
        button.textContent = "花开了"
        button.className = "ready"
        start = performance.now()
      }, 1000 + Math.random() * 2000)
      return
    }

    const ms = Math.max(1, Math.round(performance.now() - start))
    start = null
    button.className = ""
    button.textContent = "再玩一次"
    message.textContent = "反应时间 " + ms + " 毫秒"
    if (!window.HanaGame) return

    button.disabled = true
    try {
      const { live, loggedIn } = await HanaGame.session()
      if (!live || !loggedIn) return
      const { best } = await HanaGame.submitScore(ms, "speed")
      message.textContent += " · 个人最佳 " + best + " 毫秒"
    } catch {
      message.textContent += " · 未能确认榜单成绩"
    } finally {
      button.disabled = false
    }
  }
</script>
</html>
```

直接双击文件也能练习反应，但平台只在播放器中提供 `./hana-sdk.js`。本地试玩和草稿预览可以检查玩法，正式发布后登录玩家的成绩才会进入最短用时榜。

## 文件与打包

**单个 HTML** 可以任意命名，平台会将它作为 `index.html`。把样式、脚本和素材内嵌在文件里。需要单独的图片、音乐或模块时，改用**未加密的 ZIP 或导出目录**。

```text
index.html
main.js
style.css
assets/
  flower.webp
  bloom.ogg
```

- 选择目录时选中直接包含 `index.html` 的那一层。压缩时选中这一层里的文件，解压后根目录必须有非空的 `index.html`。
- 每版最多 **200 个文件**，单文件最多 **100 MB**（100,000,000 字节），展开后合计最多 **500 MB**（500,000,000 字节）。ZIP 在浏览器内解压，按解压后的文件检查。
- 包内路径最长 180 个字符，用 `/` 分隔。不要包含空路径段、单独的 `.` 或 `..`、控制字符以及 `\ : ? # %`。仅大小写不同的文件名也会被判为重复。
- 用 `./assets/flower.webp` 这样的相对地址，引用时保持大小写一致。根目录的 `hana-sdk.js` 由平台提供，打包时请排除它。

| 用途 | 支持的扩展名 |
| --- | --- |
| 页面、脚本和数据 | `html` `css` `js` `mjs` `json` `txt` `atlas` |
| 图片 | `png` `jpg` `jpeg` `webp` `gif` `avif` `svg` |
| 字体 | `woff` `woff2` `ttf` `otf` |
| 音视频 | `wav` `ogg` `mp3` `m4a` `mp4` `webm` |

使用引擎时，选择能生成纯 HTML、CSS 和 JavaScript 的网页构建，资源基准路径设为 `./`。关闭依赖 Worker 或 WebAssembly 的功能，移除 `.map`、工程文件和依赖目录。使用本项目仓库开发时可以把源文件放在根目录的 `custom-games/`，该目录由 Git 忽略，请另行备份。

## 沙箱与适配

游戏在独立域名的沙箱 iframe 中运行。可以执行脚本、绘制 Canvas、播放包内音频，也可以用 `fetch("./levels.json")` 读取包内数据。

- **资源**　把脚本、字体、音乐等依赖随包发布。沙箱会拦截外部 CDN、联网接口、嵌套页面、弹窗、表单提交、Worker 和 `eval`。
- **存储**　游戏不能直接使用 Cookie、localStorage 或 IndexedDB。用 SDK 保存进度。请勿在包内放入密钥、令牌或玩家资料。
- **画布**　如果需要读取像素或导出图片，在给图片设置 `src` 前设置 `image.crossOrigin = "anonymous"`。
- **触屏**　按播放器的可用宽高布局，在窗口大小变化时更新画布和点击坐标。提供触摸操作，避免只能用键盘或鼠标悬停才能完成的步骤。
- **声音与暂停**　等玩家主动点击后再播放声音。页面隐藏时暂停游戏循环和音乐，恢复后重新计算帧间隔。

播放器自动显示文件加载进度。进度达到 100% 时页面已就绪，游戏自己按需载入的关卡和音乐仍需单独显示加载状态。

## 接入 SDK

游戏可以独立运行，SDK 按需接入。在根目录入口页把 `<script src="./hana-sdk.js"></script>` 放在游戏脚本之前，只引入一次。所有接口都返回 Promise。下面的片段适合放在异步函数或模块中。

```js
const { live, loggedIn, unavailable } = await HanaGame.session()
const canSync = live && loggedIn && !unavailable
```

`live` 表示正在运行当前上架版，`loggedIn` 表示站点已识别登录玩家，`unavailable` 表示账号状态暂时无法获取。遇到账号服务异常时，保留当前进度并允许稍后重试。

| 能力 | 本地试玩或预览 | 正式版游客 | 正式版登录玩家 |
| --- | --- | --- | --- |
| 本机存档 | 临时 | 游客独立 | 按账号独立 |
| 社区榜 | 空榜 | 可查看 | 可查看和提交 |
| 云存档、统计、时长、成就 | 无账号数据 | 无账号数据 | 可用 |
| 昵称和头像 | 不提供 | 不提供 | 经玩家同意提供 |

- 游客主动选择登录时可调用 `await HanaGame.login()` 打开站点登录面板。调用返回时登录可能尚未完成。登录成功会重新加载播放器，提前提示玩家保存本局进度。
- 预览和游客调用云存档、提交成绩、累加统计或上报成就会失败。读取统计得到 `{}`，时长为 `0`，成就列表为空，资料为 `null`。
- 每个播放器在 10 秒内最多接受 40 次 SDK 调用。把请求放在开局、检查点和结算处，避免在逐帧循环中调用。账号变更、作品下架或网络异常都可能导致请求失败，调用处用 `try/catch` 处理。

## 本机与云存档

**本机存档** 适合游客进度和当前版本的设置。用 `HanaGame.saveProgress(value)` 保存一份 JSON，用 `HanaGame.loadProgress()` 读取。序列化后最多 16,384 个 UTF-16 代码单元。正式版按浏览器、作品版本和账号区分，游客另存。试玩或预览时只保存在内存中，重载或退出即清空。

**云存档** 适合跨设备续玩。每个账号在每款游戏有一份云存档，升级和回滚版本后共用。`HanaGame.loadCloud()` 返回保存的 JSON 值。两种存档在没有记录时都返回 `null`，彼此独立，登录后不会自动合并。

```js
async function openSave() {
  const { live, loggedIn, unavailable } = await HanaGame.session()
  if (unavailable) throw new Error("暂时无法确认账号，请稍后重试")
  const cloud = live && loggedIn
  const saved = cloud
    ? await HanaGame.loadCloud()
    : await HanaGame.loadProgress()
  if (saved != null && saved.schema !== 1) {
    throw new Error("存档格式不兼容，请保留原存档")
  }
  return {
    state: saved ?? { schema: 1, level: 1, coins: 0 },
    save: state => cloud
      ? HanaGame.saveCloud(state)
      : HanaGame.saveProgress(state)
  }
}
```

开局时调用一次 `const slot = await openSave()`，通关后更新 `slot.state.level`，再执行 `await slot.save(slot.state)`。读取失败时请保留原记录，避免用初始进度覆盖它。

- **容量**　云存档按内容动态存储，**64 KiB 是上限**。例如 `{"level":3}` 的紧凑 JSON 只有 11 字节，不会预占 64 KiB。按 UTF-8 编码计算，最多 65,536 字节。可以用 `new TextEncoder().encode(JSON.stringify(state)).length` 估算。嵌套请少于 32 层。
- **修订号**　`HanaGame.saveCloud(value)` 成功后返回 `{ revision, updatedAt }`，时间为 Unix 毫秒。播放器自动记录修订号。先读再写，每次等上次读写完成。
- **冲突**　已有存档却未读取，或另一台设备已先保存，写入会被拒绝。保留本局数据，重新读取云端副本，让玩家比较关卡、金币等信息并决定保留哪份。超时后也先核对云端结果，避免自动重试覆盖新进度。

## 统计、时长与成就

这些记录跟随账号和作品，更新版本后继续有效。统计键和成就编号都使用 1 至 64 位小写英文字母、数字、下划线或短横线，首位必须是字母或数字。为每个目标指定稳定的编号，例如 `ten_rounds`。

### 用累计局数更新进度

在正式版登录玩家完成一局后调用一次下方函数。第 3 局会把进度更新到 30%，第 10 局自动解锁。

```js
async function finishRound() {
  const { value } = await HanaGame.addStat("rounds")
  const result = await HanaGame.setAchievementProgress(
    "ten_rounds", Math.min(100, value * 10),
    "花开十次", "累计完成十局"
  )
  return { rounds: value, unlocked: result.newlyUnlocked }
}
```

- `HanaGame.addStat(key, value)` 默认加 1，单次可增加 1 至 2,147,483,647 的整数，返回累加后的 `{ value }`。每款游戏每位玩家最多 64 项，总数不能超过 JavaScript 安全整数上限。
- `HanaGame.stats()` 返回所有个人计数，例如 `{"rounds":3}`。每次成功的累加都会计数。如果成就上报失败或请求超时，先查计数，再单独更新成就，避免重复加一。
- `HanaGame.playTime()` 返回累计游玩的整秒数。播放器每 20 秒同步一次，页面隐藏、打开平台面板或资料授权框时暂停。超过 60 秒的同步间隔不计入，同一账号在同一作品同时打开多个页面只计一份时间。

### 一次解锁与查询

```js
const result = await HanaGame.unlockAchievement(
  "first_bloom", "初次花开", "第一次成功等到花开"
)
const { entries, inProgress } = await HanaGame.achievements()
```

`HanaGame.setAchievementProgress(id, progress, title, description)` 接受 0 到 100 的整数百分比，保留最高进度。首次上报建议提供名称和说明，之后可省略。`HanaGame.unlockAchievement(id, title, description)` 直接解锁，需提供名称。名称最多 40 字，说明可选，最多 120 字。

两种写入都返回 `{ newlyUnlocked, achievement }`。首次解锁时播放器会提示玩家。`entries` 是已解锁列表，含 `unlockedAt` 毫秒时间戳，`inProgress` 是进行中的列表，含 `progress`。每位玩家在每款游戏的两类记录合计最多 100 项。可从播放器的「我的成就」查看进度、统计、游玩时长和云存档时间。

例如，想给《等花开》加入「初次花开」，可以把上面的解锁调用放到示例中检查 `live` 和 `loggedIn` 之后。重复解锁同一个编号会返回 `newlyUnlocked: false`，保留首次记录。

## 昵称与头像

在玩家主动点击「使用我的资料」时再调用 `HanaGame.getProfile()`。平台会询问玩家是否同意。授权选择只对本次打开有效，拒绝、关闭弹窗或 30 秒未选择都会返回 `null`。玩家仍可匿名游玩。

```js
async function showPlayer(nameElement, imageElement) {
  const player = await HanaGame.getProfile().catch(() => null)
  nameElement.textContent = player?.nickname ?? "玩家"
  imageElement.hidden = !player?.avatar
  if (player?.avatar) imageElement.src = player.avatar
}
```

同意后返回 `{ nickname, avatar }`。头像是可直接赋给图片的 WebP 数据地址。未上传头像时使用默认图，默认图也不可用时为 `null`。用 `textContent` 展示昵称。SDK 不会提供账号编号、邮箱或登录凭证。

## 社区排行榜

`HanaGame.submitScore(value, kind, nickname)` 返回 `{ best }`。默认的 `score` 榜保留最高分，`speed` 榜保留最短用时，单位为毫秒。两种成绩都必须是 1 到 2,147,483,647 之间的整数，两次提交至少间隔一秒。

```js
const { best } = await HanaGame.submitScore(860, "score")
const { entries, mine } = await HanaGame.rankings("score")
const place = mine?.rank ? "第 " + mine.rank + " 名" : "未进前 50"
```

`HanaGame.rankings(kind)` 默认查询得分榜。`entries` 返回前 50 名，每项包含 `rank`、`name` 和 `value`。没有个人成绩时 `mine` 为 `null`，有成绩但未进前 50 名时 `mine.rank` 为 `null`。

需要展示头像时，在打开榜单时调用 `HanaGame.rankings(kind, { avatars: true })`。每条成绩会多一个 `avatar` 字段，可直接用作图片的 WebP 数据地址。读取失败时为 `null`，旧版播放器可能省略此字段，请提供备用图。只查询名次或分数时可省略第二个参数。

默认展示网站分配的云朵头像。玩家可以在播放器的「社区排行榜」单独选择在这款游戏的两个榜单公开当前上传的头像。关闭公开、更换或重置头像后，旧链接失效。游戏调用 `getProfile()` 取得的本次授权不改变公开设置。

首次报分省略昵称会生成匿名昵称。玩家可以自选 1 至 12 位汉字、英文字母、数字或下划线作为榜单昵称。榜单公开展示，避免自动把授权取得的个人昵称作为公开榜名。作品更新后保留历史最佳成绩。

## 试玩与发布

1. **本地试玩**　选好文件后联网打开试玩。作品文件和清单留在浏览器里。点「返回投稿」会保留当前表单，修改本机文件后需要重新选择。
2. **保存草稿**　填写游戏名称（最多 60 字）、简介和玩法（最多 500 字），确认拥有作品及素材的发布权限。封面可选，建议 16:9 横图，支持静态 JPG、PNG、WebP，最多 5 MiB、1,600 万像素。点「上传并保存草稿」。
3. **预览与送审**　在「我的投稿」打开「预览」，检查手机横竖屏、鼠标与触屏、音量控制、加载失败和重新开始。确认后点「提交审核」。上传中断时可在任务创建后 24 小时内选择同一份文件继续上传。
4. **上线与更新**　审核发布后，在大厅点「复制链接」分享作品。更新时从原作品选择「上传新版」，审核期间旧版仍可玩。正式分享链接 `/games?game=作品编号` 会跟随当前上线版。预览链接仅供检查，请勿公开。

请保留每次发布的源文件和构建产物。除当前上架版外，平台只保留最近创建的 3 个历史版本，未上线的已通过版本和已退回版本合并计算。

### 常见问题

- **找不到资源**　检查 ZIP 是否多套了一层目录、文件名大小写和路径开头的 `/`。本地试玩通过临时地址映射文件，动态导入和复杂资源加载器还要在草稿预览中验证。
- **HanaGame 未定义**　确认入口先引入 `./hana-sdk.js`，再运行游戏代码。从大厅打开，检查是否打包了同名文件。
- **能玩却不能同步**　查看 `session()` 的 `live` 和 `loggedIn`。即使作者已经登录，预览也不能写入正式账号数据。若刚发布了新版，重新从大厅打开当前版本。
- **新版读不到旧进度**　本机存档按版本独立。需要跨版本续玩时，在原作接入云存档并保留格式版本字段，为旧数据编写迁移逻辑。删除最后一个版本会同时清除这款游戏的云存档、统计、时长、成就和排行榜。
