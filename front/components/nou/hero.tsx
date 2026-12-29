"use client";

import { ChevronDown, ChevronLeft, ChevronRight, Music, X } from "lucide-react";
import Image from "next/image";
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
  }, [data, router]);

  function explore() {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("portals")?.scrollIntoView({ behavior: reduced ? "instant" : "smooth" });
  }

  return (
    <section className="hero" aria-label="紫藤花庭">
      <div className="hero-scene" aria-hidden="true" />
      <div className="hero-inner">
        <section className="nou-hero" aria-label={site.artist} ref={hero}>
          <div className="nou-back" aria-hidden="true" />
          <div className="nou-breeze" aria-hidden="true" />
          <h1 className="nou-sr">{site.name}</h1>
          <div className="nou-strands" role="group" aria-label="歌单，选一首点歌，左右方向键换歌" />
          {error && !data && <p className="nou-fail glass" role="status">
            歌单没有读到。<button type="button" onClick={() => mutate()}>重新加载</button>
          </p>}
          {data?.songs.length === 0 && <p className="nou-fail glass" role="status">歌单暂无歌曲。</p>}
          <div className="figure-shell">
            <button type="button" className="jewel butterfly nou-water" title="蝴蝶帮你点歌" aria-label="让蝴蝶帮你点歌" />
            <Image className="nou-figure" src="/nou/figure.webp" width={1432} height={1024} unoptimized preload
              alt="花咲浓：银白长发，发间别着紫藤花，抬起一只手，像在接垂下来的歌名" />
          </div>
          <div className="nou-rain" aria-hidden="true">
            <Image src="/nou/cloud-rain.webp" width={420} height={350} alt="" unoptimized loading="eager" />
            <div />
          </div>
          <aside className="nou-tag glass" aria-live="polite" hidden>
            <p>今天就听这首</p>
            <strong />
            <div>
              <button type="button" className="nou-copy">复制点歌</button>
              <button type="button" className="nou-water">再浇一次</button>
            </div>
            <small className="nou-copied" role="status" />
            <button type="button" className="nou-close dismiss" aria-label="关闭点歌结果"><X aria-hidden="true" /></button>
          </aside>
          <div className="nou-soil glass">
            <div>
              <p className="nou-greeting">{site.greeting}<Music className="ico" aria-hidden="true" /></p>
              <p className="nou-hint">
                <span>点一串歌名就能点歌，按左右键翻页。拿不定主意，就浇点水，让树来挑。</span>
                <span>轻点歌名点歌，左右滑动翻页</span>
              </p>
            </div>
            <div className="nou-turn" role="group" aria-label="翻看其他歌">
              <button type="button" className="nou-prev" aria-label="看前面的歌" title="也可以按键盘 ←">
                <ChevronLeft className="ico" aria-hidden="true" />
              </button>
              <b aria-hidden="true">1/1</b>
              <button type="button" className="nou-next" aria-label="看后面的歌" title="也可以按键盘 →">
                <ChevronRight className="ico" aria-hidden="true" />
              </button>
              <span className="nou-sr" role="status" />
            </div>
            <button type="button" className="nou-button nou-water">
              <svg className="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeLinecap="round" strokeWidth="1.75">
                <path d="M12 2C9 6 5.2 10 5.2 14.3a6.8 6.8 0 1 0 13.6 0C18.8 10 15 6 12 2Z M8.8 14.3c0 1.7 1.1 3 2.7 3.4" />
              </svg>
              浇水点歌
            </button>
            <a className="nou-button nou-live" href={site.liveUrl} target="_blank" rel="noopener noreferrer">
              <svg className="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeLinecap="round" strokeWidth="1.75">
                <path d="m6 2 4 4m8-4-4 4" />
                <rect x="2" y="6" width="20" height="15" rx="4" />
                <path d="M8.6 12v3m6.8-3v3" strokeWidth="2.3" />
              </svg>
              <span>去直播间<span>乘凉</span></span>
            </a>
          </div>
        </section>
        <button type="button" className="explore" aria-label="下滑探索更多内容" onClick={explore}>
          <i />向下探索<i /><ChevronDown className="ico" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
