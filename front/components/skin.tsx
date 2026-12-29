"use client";

import { usePathname } from "next/navigation";

/** 地址栏里的路径。旧版页面在 app/classic 下静态生成，那时读到的路径多一段 /classic。 */
export function useSitePath() {
  return usePathname().replace(/^\/classic(?=\/|$)/, "") || "/";
}

/** 记住访客选的版本，由 proxy.ts 读取。没选过的人看服务器的 SKIN 设置。 */
function choose(skin: "classic" | "nou") {
  document.cookie = "skin=" + skin + "; path=/; max-age=31536000; samesite=lax";
  scrollTo(0, 0); // 刷新后从页头看起
  location.reload();
}

export function SkinSwitch({ classic }: { classic: boolean }) {
  return <button type="button" className="skin-switch" onClick={() => choose(classic ? "nou" : "classic")}>
    {classic ? "换到新版" : "回到旧版"}
  </button>;
}
