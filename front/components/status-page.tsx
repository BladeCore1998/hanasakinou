import { House } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { ArtistName } from "./artist-name";
import { LiveLink } from "./live-link";
import styles from "./status-page.module.css";

export function StatusPage({ kind }: { kind: "maintenance" | "not-found" }) {
  const maintenance = kind === "maintenance";
  return (
    <main className={styles.page}>
      <Image
        className={maintenance ? styles.art : styles.art + " " + styles.lost}
        src={maintenance ? "/wisteria/maintenance.webp" : "/nou/lost.webp"}
        alt={maintenance ? "小花浓用翅膀按住电脑的散热盖，花咲浓拧紧盖板上的螺丝" : "花咲浓和小花浓看着一张拿反了的地图"}
        width={1536}
        height={1024}
        unoptimized
        preload
      />
      <div className={styles.copy}>
        <div className={styles.signature}>
          <Image className="site-avatar" src="/icon.png" alt="" width={38} height={38} unoptimized />
          <ArtistName />
        </div>
        <h1>{maintenance ? "网站检修中" : "页面走丢了"}</h1>
        <p>{maintenance ? "网站还没完工，先来直播间听首歌吧！" : "小花浓翻遍了地图，也没找到这一页。"}</p>
        {maintenance ? <LiveLink /> : (
          <Link href="/" className="button primary">
            <House size={18} aria-hidden="true" />返回首页
          </Link>
        )}
      </div>
    </main>
  );
}
