// 品牌文案、首页和「关于我」的内容随网页构建，歌曲由 FastAPI 提供。
const artist = "花咲浓";
const suffix = "Official";
const spaceUrl = "https://space.bilibili.com/15688975";

export const site = {
  artist,
  suffix,
  name: artist + suffix,
  romanName: "Hanasaki Nou",
  greeting: "你好呀，今天也来听我唱歌吧！",
  liveUrl: "https://live.bilibili.com/21345204",
  spaceUrl,
  scheduleUrl: spaceUrl + "/dynamic",
};

/** 投稿没有封面时用这张 */
export const defaultCover = "/nou/game-cover.webp";

/** B 站合集「一些翻唱」，新的在前。image 是 public/nou/covers/ 里的文件名，
 *  face 是她的脸在封面里的横向位置（%），画幅收窄时对准它。 */
export const covers = {
  intro: "缓慢学习唱歌中，一定会有出师的那一天的呜呜呜",
  url: spaceUrl + "/lists/2307539?type=season",
  songs: [
    { title: "爱的双重魔力", bv: "BV1aBc5z2EYC", date: "2026.02", image: "ai-de-shuangchong-moli", face: 82, note: "和招摇夭夭合唱" },
    { title: "我知道", bv: "BV1kUUXBgEyi", date: "2025.11", image: "wo-zhidao", face: 72 },
    { title: "千年泪", bv: "BV1zcdfYkEJU", date: "2025.04", image: "qiannian-lei", face: 33 },
    { title: "欧若拉", bv: "BV1gGCHY4Eqm", date: "2024.12", image: "ouruola", face: 71 },
    { title: "大手拉小手", bv: "BV1BE421K7Lp", date: "2024.04", image: "dashou-la-xiaoshou", face: 76 },
    { title: "5:20AM", bv: "BV1vD421H75D", date: "2024.04", image: "520am", face: 74 },
    { title: "清明雨上", bv: "BV1Dz421y7Pq", date: "2024.04", image: "qingming-yushang", face: 73 },
    { title: "胆小鬼", bv: "BV18y421b7GY", date: "2024.02", image: "danxiaogui", face: 78 },
    { title: "勾指起誓", bv: "BV1XT4m1U76m", date: "2024.01", image: "gouzhi-qishi", face: 67 },
    { title: "不眠之夜", bv: "BV1T6421V7pf", date: "2024.01", image: "bumian-zhiye", face: 27 },
  ],
};

/** 平时的开播时段，照直播间公告写。from 和 to 是北京时间几点，半点写 19.5。周一定休。 */
export const hours = {
  slots: [
    { name: "下午场", from: 14, to: 17 },
    { name: "晚上场", from: 21, to: 24 },
  ],
  note: "北京时间。开播时间不固定，这周播什么看 B 站动态里的日程表。",
};

/** 四身衣服，左旧右新，对应 public/nou/look-1.webp 到 look-4.webp */
export const looks = [
  { name: "花环白纱", when: "初版", width: 592, height: 986 },
  { name: "水手领麻花辫", when: "2024 年", width: 447, height: 986 },
  { name: "中华风", when: "2025 年除夕", width: 453, height: 986 },
  { name: "紫藤新衣", when: "2026 年生日", width: 450, height: 966 },
];

export const tree = {
  /** 古树名牌 */
  plaque: [
    ["树名", "花咲浓"],
    ["树种", "紫藤，豆科紫藤属"],
    ["树龄", "五百多年"],
    ["产地", "山西太行山"],
    ["花期", "周二到周日，周一休眠"],
    ["生日", "5 月 23 日"],
    ["养护人", "小花浓"],
    ["编号", "21345204（直播间号）"],
  ],
  note: "她说是树，就是树。",
  outfit: "现在这身是 2026 年生日回换的新衣，服设一只黄笔m，建模小路姬_Ibuki。",
  /** 年轮，从里往外越来越新 */
  rings: [
    { date: "2024.01.18", tag: "首播", text: "首播" },
    { date: "2024.04.26", tag: "百日", text: "百日纪念回" },
    { date: "2025.01.28", tag: "一周年", text: "除夕夜一周年，穿上中华风新衣" },
    { date: "2025.05.23", tag: "生日", text: "生日纪念回" },
    { date: "2026.01.30", tag: "两周年", text: "两周年，活了两年了！" },
    { date: "2026.05.23", tag: "新衣", text: "生日回，换上现在这身新衣" },
    { date: "2026.12.24", tag: "网站", text: "和小花浓们一起做的网站公开" },
  ],
};
