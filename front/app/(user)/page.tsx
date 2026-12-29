import type { CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import { PopularGames } from "@/components/nou/games";
import { Hero } from "@/components/nou/hero";
import { Hours } from "@/components/nou/hours";
import { Plaque } from "@/components/nou/plaque";
import { covers, looks, site } from "@/lib/content";

export default function Home() {
  return (
    <div className="nou">
      <Hero />

      <section className="nou-sing">
        <header>
          <h2>先听听我唱的</h2>
          <p>{covers.intro}</p>
          <a className="nou-more" href={covers.url} target="_blank" rel="noopener noreferrer">去 B 站听全部翻唱</a>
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

      <section className="nou-looks">
        <h2 aria-label="四身衣服">{[..."四身衣服"].map(char => <span key={char} aria-hidden="true">{char}</span>)}</h2>
        <ul>
          {looks.map(({ name, when, width, height }, index) => (
            <li key={name}>
              <Image src={`/nou/look-${index + 1}.webp`} width={width} height={height} alt={`${site.artist}全身立绘：${name}`} unoptimized />
              <p><strong>{name}</strong><small>{when}</small></p>
            </li>
          ))}
        </ul>
      </section>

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
  );
}
