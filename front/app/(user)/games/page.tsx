import { Suspense } from "react";
import { Hall } from "@/games/hall";
import "./hall.css";

export const metadata = { title: "小游戏大厅 · 花咲浓" };

export default function Games() {
  return <Suspense fallback={<p>正在加载小游戏…</p>}><Hall/></Suspense>;
}
