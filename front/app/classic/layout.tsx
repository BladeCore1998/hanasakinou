import { SiteShell } from "@/components/site-shell";

/** 换皮肤之前的版本。访客在页脚选了「回到旧版」，proxy.ts 会把前台地址改写到这里，地址栏不变。
 *  首页和「关于我」是原来的页面，其余页面与新版共用，只是不加载 nou.css。 */
export default function ClassicLayout({ children }: { children: React.ReactNode }) {
  return <SiteShell classic>{children}</SiteShell>;
}
