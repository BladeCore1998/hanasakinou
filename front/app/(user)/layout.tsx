import { SiteShell } from "@/components/site-shell";
import "../nou.css";

export default function UserLayout({ children }: { children: React.ReactNode }) {
  return <SiteShell>{children}</SiteShell>;
}
