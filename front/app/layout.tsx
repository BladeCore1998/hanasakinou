import type { Metadata } from "next";
import { site } from "@/lib/content";
import "./globals.css";
import "./account.css";
import "./song-list.css";
import "./nou-base.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://hanasakinou.cn"),
  title: { default: site.name + " · " + site.romanName, template: "%s · " + site.name },
  description: site.name + "的个人主页，浏览歌单、随机点歌、玩小游戏，或前往哔哩哔哩直播间。",
  openGraph: {
    type: "website", locale: "zh_CN", siteName: site.name,
    images: { url: "/nou/og.jpg", width: 1200, height: 630, alt: "花咲浓在紫藤花架下" },
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
