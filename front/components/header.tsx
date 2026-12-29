"use client";

import { ChevronDown, Flower2, Menu, Moon, Sun, UserRound, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useViewer } from "@/services/api";
import { site } from "@/lib/content";
import { ArtistName } from "./artist-name";
import { chooseTheme, useAppearance } from "./nou/garden";
import { Avatar } from "./profile";
import { useSitePath } from "./skin";

const pages = [["/", "首页"], ["/songs", "歌单"], ["/games", "小游戏"]];
const gardenPages = [...pages, ["/about", "关于我"]];
const choices = [
  { id: "day", name: "珠光", Icon: Sun },
  { id: "night", name: "星夜", Icon: Moon },
  { id: "pink", name: "花笺", Icon: Flower2 },
] as const;

export function Header({ classic }: { classic: boolean }) {
  const path = useSitePath();
  const { data } = useViewer();
  const theme = useAppearance();
  const active = choices.find(option => option.id === theme) ?? choices[0];
  const [menu, setMenu] = useState<"appearance" | "links" | null>(null);
  const header = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLButtonElement>(null);
  const links = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!menu) return;
    if (menu === "links") links.current?.querySelector("a")?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (!header.current?.contains(e.target as Node)) setMenu(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenu(null);
      (menu === "links" ? toggle : picker).current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);

  return (
    <header className={classic ? "site-header" : "site-header nou-header"} ref={header}
      onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setMenu(null); }}
      onClick={e => { if ((e.target as Element).closest("a")) setMenu(null); }}>
      <div className={classic ? "wrap top" : "top glass"}>
        <Link href="/" className="brand" aria-label={site.name}>
          {classic ? <>
            <Image className="site-avatar" src="/icon.png" alt="" width={50} height={50} unoptimized />
            <ArtistName />
          </> : <>
            <Image src="/nou/garden/signet.svg" alt="" width={44} height={44} unoptimized />
            {site.artist}<em lang="en">{site.suffix}</em>
          </>}
        </Link>
        <nav id="site-links" ref={links} className={menu === "links" ? "expanded" : undefined} aria-label="主导航">
          {(classic ? pages : gardenPages).map(([href, title]) => (
            <Link key={href} href={href} aria-current={path === href ? "page" : path.startsWith(href + "/") ? "location" : undefined}>
              {title}
            </Link>
          ))}
        </nav>
        <div className={classic ? "user-links" : "user-links tools"}>
          {!classic && <div className="skin">
            <button className="skin-btn" ref={picker} type="button" aria-expanded={menu === "appearance"}
              aria-label={"切换外观，当前为" + active.name} aria-controls="themes"
              onClick={() => setMenu(menu === "appearance" ? null : "appearance")}>
              <span><active.Icon size={18} />{active.name}</span><ChevronDown className="ico" />
            </button>
            <div id="themes" className="glass" hidden={menu !== "appearance"} role="group" aria-label="选择外观">
              {choices.map(({ id, name, Icon }) => (
                <button key={id} type="button" aria-pressed={id === theme}
                  onClick={() => { chooseTheme(id); setMenu(null); picker.current?.focus({preventScroll: true}); }}>
                  <Icon size={18} />{name}
                </button>
              ))}
            </div>
          </div>}
          {data?.admin && path !== "/account" && <Link className="admin-shortcut" href="/admin">管理后台</Link>}
          <Link className="user-link" href="/account" aria-current={path === "/account" ? "page" : undefined}
            aria-label={data?.username ? (data.nickname ? data.nickname + "，" : "") + "我的账号" : "登录 / 注册"}>
            {data?.username ? <>
              <Avatar username={data.username} src={data.avatar_url} size={26}/>
              <span className="user-nickname" title={data.nickname ?? undefined}>{data.nickname ?? "我的账号"}</span>
            </> :
              <><UserRound size={17}/><span className="login-label">登录 / 注册</span></>}
          </Link>
          {!classic && <button type="button" ref={toggle} className="menu" aria-label="主导航"
            aria-expanded={menu === "links"} aria-controls="site-links"
            onClick={() => setMenu(menu === "links" ? null : "links")}>
            {menu === "links" ? <X size={22} /> : <Menu size={22} />}
          </button>}
        </div>
      </div>
    </header>
  );
}
