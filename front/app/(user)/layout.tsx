import { Suspense } from "react";
import { Header } from "@/components/header";
import { SiteVisits } from "@/components/site-visits";
import { site } from "@/lib/content";

export default function UserLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      <main>{children}</main>
      <footer>© {site.romanName}</footer>
      <Suspense fallback={null}><SiteVisits /></Suspense>
    </>
  );
}
