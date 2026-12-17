import { Music2, AudioLines, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { LiveLink } from "@/components/live-link";
import { Songs } from "@/components/songs";
import { site } from "@/lib/content";

export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div className="intro">
            <div className="eyebrow"><AudioLines size={19} /> 虚拟主播</div>
            <h1 aria-label={site.name}>{site.artist}<em>{site.suffix}</em></h1>
            <div className="roman">{site.romanName}</div>
            <p>{site.greeting}<Link className="about-link" href="/about">关于我<ArrowUpRight size={15} /></Link></p>
            <div className="actions">
              <LiveLink />
              <Link className="button" href="/songs"><Music2 size={18} />浏览歌单</Link>
            </div>
          </div>
        </div>
        <svg className="wave" aria-hidden="true" viewBox="0 0 1440 50" preserveAspectRatio="none">
          <path fill="white" opacity=".6" d="M0 12Q290 66 690 18T1440 10V50H0Z" />
          <path fill="currentColor" d="M0 24Q280 60 720 24T1440 28V50H0Z" />
        </svg>
      </section>
      <div className="wrap featured-songs">
        <Songs mode="preview" />
      </div>
    </>
  );
}
