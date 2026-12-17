import type { Metadata } from "next";
import { site } from "@/lib/content";
import "./globals.css";
import "./account.css";
import "./song-list.css";

export const metadata: Metadata = {
  title: { default: site.name + " · " + site.romanName, template: "%s · " + site.name },
  description: "虚拟主播" + site.name + "的个人主页，进入哔哩哔哩直播间，浏览和收藏歌曲。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
