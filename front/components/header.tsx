"use client";

import { Heart, UserRound } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useViewer } from "@/services/api";
import { site } from "@/lib/content";
import { ArtistName } from "./artist-name";

const pages = [["/", "首页"], ["/songs", "歌单"], ["/games", "小游戏"]];

export function Header() {
  const path = usePathname();
  const { data } = useViewer();

  return (
    <header className="site-header">
      <div className="wrap top">
        <Link href="/" className="brand" aria-label={site.name}>
          <Image className="site-avatar" src="/icon.png" alt="" width={50} height={50} unoptimized />
          <ArtistName />
        </Link>
        <nav aria-label="主导航">
          {pages.map(([href, title]) => (
            <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
              {title}
            </Link>
          ))}
        </nav>
        <div className="user-links">
          <Link className="favorites" aria-label="我的收藏" href="/favorites" aria-current={path === "/favorites" ? "page" : undefined}>
            <Heart size={17} /><span>我的收藏</span>
          </Link>
          <Link className="user-link" href="/account" aria-current={path === "/account" ? "page" : undefined}>
            <UserRound size={17} />{data?.username ? "我的账号" : "登录 / 注册"}
          </Link>
        </div>
      </div>
    </header>
  );
}
