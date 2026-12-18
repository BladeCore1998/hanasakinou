import { Heart, Music2 } from "lucide-react";

const sections = {
  songs: { title: "歌单", icon: Music2 },
  favorites: { title: "我的收藏", icon: Heart },
};

type Props = {
  name: keyof typeof sections;
  demo: boolean;
  children: React.ReactNode;
};

export function Section({ name, demo, children }: Props) {
  const { title, icon: Icon } = sections[name];
  return (
    <section className="panel">
      <div className="section-title">
        <Icon size={24} />
        <h1>{title}</h1>
        {demo && <small>示例</small>}
      </div>
      {children}
    </section>
  );
}
