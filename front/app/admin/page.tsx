import { AdminPanel } from "./panel";

export const metadata = { title: "管理后台", robots: { index: false } };

export default function Admin() {
  return <AdminPanel />;
}
