import { StatusPage } from "@/components/status-page";

export const metadata = {
  title: "网站检修中",
  description: "网站还在建设中，欢迎先来哔哩哔哩直播间听歌。",
  robots: { index: false },
};

export default function Maintenance() {
  return <StatusPage kind="maintenance" />;
}
