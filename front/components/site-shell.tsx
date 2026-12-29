import { Suspense } from "react";
import { site } from "@/lib/content";
import { Header } from "./header";
import { SiteVisits } from "./site-visits";
import { SkinSwitch } from "./skin";

/** 前台页面共用的页头和页脚，classic 是旧版外观 */
export function SiteShell({ classic = false, children }: { classic?: boolean; children: React.ReactNode }) {
  return (
    <>
      <Header classic={classic} />
      <main>{children}</main>
      <footer>© {site.romanName}<SkinSwitch classic={classic} /></footer>
      <Suspense fallback={null}><SiteVisits /></Suspense>
    </>
  );
}
