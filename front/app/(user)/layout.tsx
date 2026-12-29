import { SiteShell } from "@/components/site-shell";
import { Garden } from "@/components/nou/garden";
import "../crystal.css";
import "../crystal-home.css";
import "../crystal-stage.css";
import "../crystal-pages.css";

export default function UserLayout({ children }: { children: React.ReactNode }) {
  return <Garden><SiteShell>{children}</SiteShell></Garden>;
}
