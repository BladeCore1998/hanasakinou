import { ArrowRight, Heart, Music2 } from "lucide-react";
import Link from "next/link";


const sections = {
  songs: { title: "歌单", subtitle: "Song list", icon: Music2 },
  favorites: { title: "我的收藏", subtitle: "Favorites", icon: Heart },
};

type Props = {
  name: keyof typeof sections;
  preview?: boolean;
  demo: boolean;
  children: React.ReactNode;
};

export function Section({ name, preview, demo, children }: Props) {
  const { title, subtitle, icon: Icon } = sections[name];
  const Heading = preview ? "h2" : "h1";
  return (
    <section className="panel">
      <div className="section-title">
        <Icon size={24} />
        <Heading>{title}</Heading>
        <span className="en">{subtitle}</span>
        {demo && <small>示例</small>}
        {preview && <Link href={"/" + name} aria-label={"查看全部" + title}>查看全部 <ArrowRight size={15} /></Link>}
      </div>
      {children}
    </section>
  );
}
