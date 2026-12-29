"use client";

import Image from "next/image";
import Link from "next/link";
import useSWR from "swr";
import { defaultCover } from "@/lib/content";
import { listGames } from "@/services/games";

/** 大厅里最热门的五款 */
export function PopularGames() {
  const { data, error } = useSWR(["games", "home"], () => listGames("all", 1, undefined, "popular"),
    { errorRetryCount: 2 });

  return (
    <section className="nou-games">
      <header>
        <h2>小游戏</h2>
        <p>{data?.total ? data.total + " 款" : ""}社区作品，打开就能玩。</p>
        <Link className="nou-more" href="/games">去大厅看全部</Link>
      </header>
      {data ? <div>
        {data.items.slice(0, 5).map(game => (
          <Link key={game.id} href={"/games?game=" + encodeURIComponent(game.id)}>
            <Image src={game.cover_url || defaultCover} width={640} height={360} alt="" unoptimized />
            <strong>{game.title}</strong>
            <small>{game.play_count.toLocaleString("zh-CN")} 次游玩</small>
          </Link>
        ))}
      </div> : !error && <div aria-busy="true">
        {[1, 2, 3, 4, 5].map(place => (
          <span key={place}>
            <Image src={defaultCover} width={640} height={360} alt="" unoptimized />
            <strong>正在读取…</strong>
          </span>
        ))}
      </div>}
    </section>
  );
}
