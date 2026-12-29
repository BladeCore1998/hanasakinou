import Image from "next/image";
import Link from "next/link";
import { LiveLink } from "@/components/live-link";
import { Plaque } from "@/components/nou/plaque";
import { site, tree } from "@/lib/content";

export const metadata = { title: "关于我" };

const center = 320;
const round = (value: number) => Math.round(value * 10) / 10;

/** 年轮不是正圆，半径随角度轻轻起伏 */
function point(radius: number, seed: number, angle: number) {
  const r = radius * (1 + 0.024 * Math.sin(angle * 3 + seed * 0.5) + 0.012 * Math.sin(angle * 5 - seed * 0.4));
  return [round(center + r * Math.cos(angle)), round(center + r * Math.sin(angle))];
}
function ring(radius: number, seed: number) {
  const points = Array.from({ length: 73 }, (_, i) => point(radius, seed, i / 72 * Math.PI * 2).join(" "));
  return "M" + points.join("L") + "Z";
}

function Rings() {
  const rings = tree.rings.length * 2 - 1; // 每件事一圈粗的，中间隔一圈细的
  const radius = (index: number) => 144 + 132 * index / Math.max(rings - 1, 1);
  return (
    <section className="nou-rings">
      <div className="nou-events">
        <em className="sup" lang="en">Memories</em>
        <h2>年轮</h2>
        <ol>
          {tree.rings.map(({ date, text }) => <li key={date}><time>{date}</time>{text}</li>)}
        </ol>
      </div>
      <div className="nou-memory" aria-hidden="true">
        <svg viewBox="0 0 640 640" fill="none">
          {Array.from({ length: rings }, (_, i) => (
            <path key={i} className={i % 2 ? "nou-thin" : undefined} d={ring(radius(i), i / 2)} />
          ))}
          {tree.rings.map(({ date, tag }, i) => {
            const angle = (i / tree.rings.length - 0.35) * Math.PI * 2;
            const [x, y] = point(radius(i * 2), i, angle);
            return (
              <g key={date}>
                <circle cx={x} cy={y} r="9" />
                <text x={Math.max(73, Math.min(567, x))} y={y < center ? y - 20 : y + 44}>{tag}</text>
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}

export default function About() {
  return (
    <div className="nou nou-about">
      <section className="nou-me">
        <div>
          <em className="sup" lang="en">{site.romanName}</em>
          <h1>关于我</h1>
          <p>{site.greeting}</p>
          <p>我在哔哩哔哩直播，开播时间不固定。来<Link href="/songs">歌单</Link>里挑一首喜欢的歌，或者试试随机点歌吧。</p>
          <LiveLink />
          <small>{tree.outfit}</small>
        </div>
        <figure className="nou-portrait">
          <Image src="/nou/portrait-2026.webp" width={1260} height={2048} unoptimized preload
            alt="花咲浓 2026 年紫藤新衣立绘，银白发顶翘着一缕呆毛" />
        </figure>
        <Plaque />
      </section>
      <Rings />
    </div>
  );
}
