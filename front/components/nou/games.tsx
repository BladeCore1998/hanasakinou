"use client";

import { ChevronRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import useSWR from "swr";
import { defaultCover } from "@/lib/content";
import { useCatalog } from "@/services/api";
import { listGames } from "@/services/games";

// 入口卡和人气榜使用同一份 SWR 缓存，读取失败时仍可通过入口进入对应页面。
function useHomeGames() {
  return useSWR(["games", "home"], () => listGames("all", 1, undefined, "popular"),
    { errorRetryCount: 2 });
}

export function HomePortals() {
  const { data: catalog } = useCatalog();
  const { data: games } = useHomeGames();

  function showSchedule() {
    const schedule = document.getElementById("nou-hours");
    schedule?.focus({ preventScroll: true });
    schedule?.scrollIntoView({
      block: "center",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return (
    <nav className="portals" id="portals" aria-label="花庭导览">
      <Link className="portal glass" href="/songs">
        <i className="jewel disc" aria-hidden="true" />
        <span><strong>紫藤歌单</strong><small>{catalog ? catalog.songs.length + " 首歌曲" : "浏览歌单"}</small></span>
        <ChevronRight className="ico" aria-hidden="true" />
      </Link>
      <Link className="portal glass" href="/games">
        <i className="jewel pad" aria-hidden="true" />
        <span><strong>小游戏厅</strong><small>{games ? games.total + " 款社区游戏" : "社区游戏"}</small></span>
        <ChevronRight className="ico" aria-hidden="true" />
      </Link>
      <button className="portal glass" type="button" aria-controls="nou-hours" onClick={showSchedule}>
        <i className="jewel date" aria-hidden="true" />
        <span><strong>直播日程</strong><small>周二至周日 · 周一休息</small></span>
        <ChevronRight className="ico" aria-hidden="true" />
      </button>
    </nav>
  );
}

/** 大厅里最热门的五款 */
export function PopularGames() {
  const { data, error, mutate } = useHomeGames();

  return (
    <section className="nou-games">
      <header>
        <em className="sup" lang="en">Hana arcade</em>
        <h2>人气小游戏</h2>
        {error && !data ? (
          <p role="status">暂时没读到游戏。<button type="button" className="game-retry" onClick={() => mutate()}>重新加载</button></p>
        ) : (
          <p>{data ? data.total + " 款" : ""}社区作品，和小花浓一起玩。</p>
        )}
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
