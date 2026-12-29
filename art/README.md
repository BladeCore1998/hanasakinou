# 项目美术参考

[花咲浓角色档案](../docs/花咲浓-角色档案.md) · [作品年表与演唱署名](../docs/花咲浓-作品考据.md) · [B 站美术来源](hanasaki-nou/bilibili/README.md) · [离线图册和投稿检索](hanasaki-nou/bilibili/index.html)

本人公开的初期、中华风、紫藤白裙三期造型分别归档。下方的项目设定图以 2026 年白裙款为参考，补绘内容随图说明。

绘制网站插画、直播表情和小游戏角色时，以以下两张设定图为造型参考。点击图名可查看原尺寸 PNG。

这里只收录网站美术和共用设定。小游戏专属原稿、效果图和生成提示词放在 `custom-games/<游戏目录>/art/`，运行素材和封面放在同一游戏的 `assets/`。Git 会忽略整个 `custom-games/`，请随游戏源码另行备份。

## 花咲浓 · 主播

[低跟花扣鞋版 · 1536 × 1024](hanasaki-nou/花咲浓-角色设定图-低跟花扣鞋版.png)

![花咲浓的正面、侧面、背面、表情、配饰和色卡](hanasaki-nou/花咲浓-角色设定图-低跟花扣鞋版.png)

- 银白长发两侧各有一条细辫，额链中央是淡紫色蝴蝶。颈饰上的蓝色菱形宝石与冰蓝眼睛呼应。
- 花藤只绕在角色左腿，正面看在画面右侧，背面看在画面左侧。
- 珍珠白低跟鞋的淡紫交叉带与宽袖系带呼应，外侧有小花扣，脚踝花藤露在鞋口上方。

侧背面是根据正面立绘补绘的视图，鞋款为新增设计。[无鞋初稿](hanasaki-nou/花咲浓-角色设定图.png)保留供对照。新版前台的插画和配色约定见[一架紫藤](hanasaki-nou/nou/README.md)，旧版前台、管理后台和检修页的插画见[紫藤花素材](hanasaki-nou/wisteria/README.md)。

### 花咲浓 · 原版主播签名

[下载原版签名 PNG](hanasaki-nou/花咲浓-原版主播签名.png) · 1280 × 1280 · 300 dpi · 透明背景

由项目方提供的原始文件，保留完整画布与透明通道。网页标题使用的字体与这份手写签名分别存放。

<img src="hanasaki-nou/花咲浓-原版主播签名.png" alt="花咲浓原版手写签名，带花朵和蝴蝶结" width="320">

## 小花浓 · 直播间观众（DD）

[草帽云签名版 · 3200 × 2160](hanasaki-nou/xiaohuanong/小花浓-直播间观众设定图.png) · [可编辑排版 SVG](hanasaki-nou/xiaohuanong/小花浓-直播间观众设定图.svg) · [角色故事与状态说明](hanasaki-nou/xiaohuanong/README.md)

![小花浓的草帽云造型、侧背面、四种直播状态和花咲浓手写签名](hanasaki-nou/xiaohuanong/小花浓-直播间观众设定图.png)

- 常态是戴草帽的奶白云朵，额前有桃色卷纹，脸颊有花形雀斑，两只小翅膀悬在身体两侧。正面看，紫花和薄荷绿叶在帽檐右侧。
- 应援时挥动荧光棒，听歌时闭眼轻飘。想听返场时落下花雨，生气时变成雷云。
- 左下角是主播花咲浓的手写签名。SVG 内嵌了签名原图，排版时可单独取用。

## 网站标题字体

网页使用本地 WOFF2 子集。字体与原始授权文件保存在 [front/public/fonts](../front/public/fonts/)。

| 字体 | 使用范围 | 来源和授权 |
| --- | --- | --- |
| 花咲浓圆体字标 | 花、咲、浓三个专用字形 | [字形源文件](hanasaki-nou/wordmark.py) · [首页花结](../front/public/wisteria/wordmark-bow.svg) |
| 资源圆体 CN Bold 0.990 | 旧版前台和管理后台的中文标题 | [Resource Han Rounded](https://github.com/CyanoHao/Resource-Han-Rounded/releases/tag/v0.990) · [OFL](../front/public/fonts/rounded-cn-OFL.txt) |
| 歌名宋（思源宋体 2.003） | 新版前台、检修页和 404 的标题，新版的歌名 | [Noto Serif SC](https://github.com/google/fonts/tree/main/ofl/notoserifsc) · [OFL](../front/public/fonts/nou-song-OFL.txt) |
| Fredoka 2.001 | Official 和 Hanasaki Nou | [Google Fonts](https://github.com/google/fonts/tree/main/ofl/fredoka) · [OFL](../front/public/fonts/fredoka-OFL.txt) |

网站字标是独立绘制的三枚字形，与原版签名分开存放。安装 FontTools、Brotli 和 skia-pathops 后，在仓库根目录运行 `python art/hanasaki-nou/wordmark.py` 可重新生成字标字体。

歌手、表单和说明文字使用系统字体。旧版或管理后台新增标题时，将新字补入下列字符集。在原始字体所在目录生成子集，再复制到网页字体目录。

```sh
python -m fontTools.subset ResourceHanRoundedCN-Bold.ttf --text="花咲浓管理后台歌单我的收藏账号网站检修中页面走丢了新增编辑曲批量导入出直播间首页小游戏找回密码圣诞返场中休息重新开始？成功！演谢幕图鉴排行榜登录挑战" --flavor=woff2 --output-file=rounded-cn.woff2
python -m fontTools.varLib.instancer "Fredoka[wdth,wght].ttf" wght=630 wdth=100 --output=fredoka-630.ttf
python -m fontTools.subset fredoka-630.ttf --text="OfficialHanasaki Nou" --flavor=woff2 --output-file=fredoka-brand.woff2
```

歌名宋分成三个文件。`nou-song-a` 是站内现有的标题和歌名用字，`nou-song-b` 是其余常用汉字，`nou-song-kana` 是日文假名。新歌名或新标题出现 a 里没有的字时，浏览器会自动下载另外两个，不必重新裁剪。更少见的字使用系统宋体。

想把常用的新字并入 a，先把字补进 [nou-base.css](../front/app/nou-base.css) 中 a 的 `unicode-range`，再用同一份范围裁剪。裁剪后将字体内部名称改为 Nou Song。

```sh
python -m fontTools.varLib.instancer "NotoSerifSC[wght].ttf" wght=500:900 --output=song.ttf
python -m fontTools.subset song.ttf --unicodes="U+20-7E,U+B7,……" --layout-features='*' --no-hinting --desubroutinize --flavor=woff2 --output-file=nou-song-a.woff2
```
