import { Songs } from "@/components/songs";

export const metadata = { title: "我的收藏" };

export default function Page() {
  return <div className="single"><Songs mode="favorites" /></div>;
}
