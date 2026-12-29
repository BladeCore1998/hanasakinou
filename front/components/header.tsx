"use client";

import { UserRound } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useViewer } from "@/services/api";
import { site } from "@/lib/content";
import { ArtistName } from "./artist-name";
import { Avatar } from "./profile";
import { useSitePath } from "./skin";

const pages = [["/", "首页"], ["/songs", "歌单"], ["/games", "小游戏"]];

export function Header({ classic }: { classic: boolean }) {
  const path = useSitePath();
  const { data } = useViewer();

  return (
    <header className={classic ? "site-header" : "site-header nou-header"}>
      <div className="wrap top">
        <Link href="/" className="brand" aria-label={site.name}>
          <Image className="site-avatar" src="/icon.png" alt="" width={50} height={50} unoptimized />
          <ArtistName />
        </Link>
        <nav aria-label="主导航">
          {pages.map(([href, title]) => (
            <Link key={href} href={href} aria-current={path === href ? "page" : path.startsWith(href + "/") ? "location" : undefined}>
              {title}
            </Link>
          ))}
        </nav>
        <div className="user-links">
          {data?.admin && path !== "/account" && <Link className="admin-shortcut" href="/admin">管理后台</Link>}
          <Link className="user-link" href="/account" aria-current={path === "/account" ? "page" : undefined}
            aria-label={data?.nickname ? `${data.nickname}，我的账号` : undefined}>
            {data?.username ? <>
              <Avatar username={data.username} src={data.avatar_url} size={26}/>
              <span className="user-nickname" title={data.nickname ?? undefined}>{data.nickname ?? "我的账号"}</span>
            </> :
              <><UserRound size={17}/>登录 / 注册</>}
          </Link>
        </div>
      </div>
    </header>
  );
}
