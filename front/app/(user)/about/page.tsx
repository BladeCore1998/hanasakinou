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
  const radius = (index: number) => 66 + 235 * index / (rings - 1);
  return (
    <section className="nou-rings">
      <h2>年轮</h2>
      <svg viewBox="0 0 640 640" aria-hidden="true">
        {Array.from({ length: rings }, (_, i) => (
          <path key={i} className={i % 2 ? "nou-thin" : undefined} d={ring(radius(i), i / 2)} />
        ))}
        <circle className="nou-pith" cx={center} cy={center} r="26" />
        {tree.rings.map(({ date, tag }, i) => {
          const [x, y] = point(radius(i * 2), i, (i * 51 - 128) / 180 * Math.PI);
          return <g key={date}><circle cx={x} cy={y} r="10" /><text x={x + 18} y={y + 9}>{tag}</text></g>;
        })}
      </svg>
      <ol>
        {tree.rings.map(({ date, text }) => <li key={date}><time>{date}</time>{text}</li>)}
      </ol>
    </section>
  );
}

export default function About() {
  return (
    <div className="nou">
      <section className="nou-me">
        <div>
          <h1>关于我</h1>
          <p>{site.greeting}</p>
          <p>我在哔哩哔哩直播，开播时间不固定。来<Link href="/songs">歌单</Link>里挑一首喜欢的歌，或者试试随机点歌吧。</p>
          <LiveLink />
          <small>{tree.outfit}</small>
        </div>
        <Image src="/nou/model.webp" width={844} height={1080} alt="花咲浓 2026 年的新衣模型" unoptimized preload />
        <Plaque />
      </section>
      <Rings />
    </div>
  );
}
