"use client";

import { ArrowLeft, ArrowRight, ArrowUpRight, Droplet, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { site } from "@/lib/content";
import { useCatalog } from "@/services/api";
import { mountTrellis, type Trellis } from "./trellis";

/** 首屏。歌名、吊牌和雨都由 trellis.ts 直接写进 DOM，这里只给出骨架和歌单。 */
export function Hero() {
  const hero = useRef<HTMLElement>(null);
  const trellis = useRef<Trellis>(null);
  const router = useRouter();
  const { data, error, mutate } = useCatalog();

  useEffect(() => {
    const mounted = mountTrellis(hero.current!, () => router.push("/songs"));
    trellis.current = mounted;
    return () => mounted.stop();
  }, [router]);
  useEffect(() => {
    if (data) trellis.current?.hang(data.songs);
  }, [data]);

  return (
    <section className="nou-hero" aria-label={site.artist} ref={hero}>
      <div className="nou-back" aria-hidden="true" />
      <div className="nou-breeze" aria-hidden="true" />
      <h1 className="nou-sr">{site.name}</h1>
      <div className="nou-strands" role="group" aria-label="歌单，选一首点歌，左右方向键换歌" />
      {error && !data && <p className="nou-fail" role="status">
        歌单没有读到。<button type="button" onClick={() => mutate()}>重新加载</button>
      </p>}
      <Image className="nou-figure" src="/nou/figure.webp" width={1432} height={1024} unoptimized preload
        alt="花咲浓：银白长发，发间别着紫藤花，抬起一只手，像在接垂下来的歌名" />
      <div className="nou-rain" aria-hidden="true">
        <Image src="/nou/cloud-rain.webp" width={420} height={350} alt="" unoptimized />
        <div />
      </div>
      <aside className="nou-tag" aria-live="polite" hidden>
        <p>今天就听这首</p>
        <strong />
        <div>
          <button type="button" className="nou-copy">复制点歌</button>
          <button type="button" className="nou-water">再浇一次</button>
        </div>
        <small className="nou-copied" role="status" />
        <button type="button" className="nou-close" aria-label="关闭点歌结果"><X aria-hidden="true" /></button>
      </aside>
      <div className="nou-soil">
        <div>
          <p className="nou-greeting">{site.greeting}<Link href="/about">关于我</Link></p>
          <p className="nou-hint">点一串歌名就能点歌，按左右键翻页。拿不定主意，就浇点水，让树来挑。</p>
        </div>
        <div className="nou-turn" role="group" aria-label="翻看其他歌">
          <button type="button" className="nou-prev" aria-label="看前面的歌" title="也可以按键盘 ←">
            <ArrowLeft aria-hidden="true" />
          </button>
          <b aria-hidden="true">1/1</b>
          <button type="button" className="nou-next" aria-label="看后面的歌" title="也可以按键盘 →">
            <ArrowRight aria-hidden="true" />
          </button>
          <span className="nou-sr" role="status" />
        </div>
        <button type="button" className="nou-button nou-water"><Droplet aria-hidden="true" />浇水点歌</button>
        <a className="nou-button nou-live" href={site.liveUrl} target="_blank" rel="noopener noreferrer">
          <span>去直播间<span>乘凉</span></span><ArrowUpRight aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
