import type { Metadata } from "next";
import { site } from "@/lib/content";
import "./globals.css";
import "./account.css";
import "./song-list.css";

export const metadata: Metadata = {
  title: { default: site.name + " · " + site.romanName, template: "%s · " + site.name },
  description: site.name + "的个人主页，浏览歌单、随机点歌、玩小游戏，或前往哔哩哔哩直播间。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
