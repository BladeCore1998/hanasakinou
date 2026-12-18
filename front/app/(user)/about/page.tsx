import Link from "next/link";
import { LiveLink } from "@/components/live-link";
import { ArtistName } from "@/components/artist-name";
import { site } from "@/lib/content";

export const metadata = { title: "关于我" };

export default function About() {
  return (
    <div className="single">
      <article className="panel about">
        <div className="portrait" role="img" aria-label={site.name + " 的紫藤花头像"} />
        <div>
          <h1 aria-label={site.name}><ArtistName /></h1>
          <p>{site.greeting}</p>
          <p>我在哔哩哔哩直播，开播时间不固定。来<Link href="/songs">歌单</Link>里挑几首喜欢的歌，点个爱心，下次就能在「我的收藏」里找到啦。</p>
          <LiveLink />
        </div>
      </article>
    </div>
  );
}
