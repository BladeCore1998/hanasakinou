import { Suspense } from "react";
import { Hall } from "@/games/hall";
import "../../(user)/games/hall.css";

export const metadata = { title: "游戏审核", robots: { index: false } };

export default function GameReview() {
  return <main>
    <Suspense fallback={<p>正在加载游戏审核…</p>}><Hall moderation/></Suspense>
  </main>;
}
