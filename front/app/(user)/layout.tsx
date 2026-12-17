import { Header } from "@/components/header";
import { site } from "@/lib/content";

export default function UserLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      <main>{children}</main>
      <footer>© {site.romanName} <span>✦</span> {site.name}</footer>
    </>
  );
}
