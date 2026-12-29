import type { CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import { HomePortals, PopularGames } from "@/components/nou/games";
import { Hero } from "@/components/nou/hero";
import { Hours } from "@/components/nou/hours";
import { Looks } from "@/components/nou/looks";
import { Plaque } from "@/components/nou/plaque";
import { covers, site } from "@/lib/content";

export default function Home() {
  return (
    <div className="nou">
      <Hero />

      <div className="garden">
        <HomePortals />

        <section className="nou-sing">
          <header>
            <em className="sup" lang="en">Cover collection</em>
            <h2>翻唱精选</h2>
            <p>{covers.intro}</p>
            <a className="nou-more" href={covers.url} target="_blank" rel="noopener noreferrer">在 B 站听全部</a>
            <Image src="/nou/cloud-music.webp" width={420} height={287} alt="" unoptimized />
          </header>
          <ul>
            {covers.songs.map(song => (
              <li key={song.bv} style={{ "--face": song.face + "%" } as CSSProperties}>
                <a href={"https://www.bilibili.com/video/" + song.bv + "/"} target="_blank" rel="noopener noreferrer">
                  <strong>{song.title}</strong>
                  <span><Image src={"/nou/covers/" + song.image + ".webp"} width={747} height={560} alt="" unoptimized /></span>
                  <small>{song.note ?? song.date}</small>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <Hours />
        <PopularGames />

        <Looks />

        <section className="nou-tree">
          <Image src="/nou/tree.webp" width={1254} height={1254} unoptimized
            alt="花咲浓坐在老紫藤树下抬头看花，小花浓趴在旁边睡着了" />
          <Plaque />
        </section>

        <section className="nou-end">
          <h2>请多帮小树浇水</h2>
          <Image src="/nou/cloud-back.webp" width={420} height={289} alt="" unoptimized />
          <nav aria-label="首页入口">
            <a href={site.liveUrl} target="_blank" rel="noopener noreferrer">直播间</a>
            <a href={site.spaceUrl} target="_blank" rel="noopener noreferrer">B 站空间</a>
            <Link href="/songs">歌单</Link>
            <Link href="/games">小游戏</Link>
            <Link href="/about">关于我</Link>
          </nav>
        </section>
      </div>
    </div>
  );
}
