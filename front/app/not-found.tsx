import { StatusPage } from "@/components/status-page";

export const metadata = { title: "404 · 页面走丢了" };

export default function NotFound() {
  return <StatusPage kind="not-found" />;
}
