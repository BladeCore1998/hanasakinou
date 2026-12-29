import { ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { ArtistName } from "@/components/artist-name";
import { site } from "@/lib/content";
import "./home-motion.css";

export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="hero-breeze" aria-hidden="true">
          <div className="petals">
            {Array.from({ length: 10 }, (_, index) => <i key={index} />)}
          </div>
          <div className="butterfly-glow"><i /><i /><i /></div>
        </div>
        <div className="wrap">
          <div className="intro">
            <h1 aria-label={site.name}><ArtistName /></h1>
            <div className="roman" lang="en">{site.romanName}</div>
            <p>{site.greeting}<Link className="about-link" href="/about">关于我<ArrowUpRight size={15} /></Link></p>
          </div>
        </div>
        <svg className="wave" aria-hidden="true" viewBox="0 0 1440 50" preserveAspectRatio="none">
          <path fill="white" opacity=".6" d="M0 18q360 32 720 0t720 0t720 0t720 0V50H0Z" />
          <path fill="currentColor" d="M0 27q360 28 720 0t720 0t720 0t720 0V50H0Z" />
        </svg>
      </section>
      <nav className="wrap home-cards" aria-label="首页入口">
        <Link className="home-card songs-card" href="/songs">
          <span>歌单<ArrowRight aria-hidden="true" /></span>
          <small>挑一首想听的歌</small>
        </Link>
        <Link className="home-card games-card" href="/games">
          <span>小游戏<ArrowRight aria-hidden="true" /></span>
          <small>一起来玩吧</small>
        </Link>
        <a className="home-card live-card" href={site.liveUrl} target="_blank" rel="noopener noreferrer"
          title="在新标签页打开哔哩哔哩直播间">
          <span>直播间<ArrowUpRight aria-hidden="true" /></span>
          <small>去哔哩哔哩看直播</small>
        </a>
      </nav>
    </>
  );
}
