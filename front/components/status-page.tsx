import { House } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { site } from "@/lib/content";
import { LiveLink } from "./live-link";
import styles from "./status-page.module.css";

export function StatusPage({ kind }: { kind: "maintenance" | "not-found" }) {
  const maintenance = kind === "maintenance";
  return (
    <main className={styles.page}>
      <Image
        className={styles.art}
        src={`/wisteria/${kind}.webp`}
        alt={maintenance ? "花咲浓正在修电脑，小花浓帮忙递螺丝" : "花咲浓和小花浓在 404 路牌下查看地图"}
        width={1536}
        height={1024}
        unoptimized
        preload
      />
      <div className={styles.copy}>
        <div className={styles.signature}>
          <Image className="site-avatar" src="/icon.png" alt="" width={38} height={38} unoptimized />
          <span>{site.name}<small>{site.romanName}</small></span>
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
