import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ArtistName } from "@/components/artist-name";
import { Account } from "@/components/account";
import { Editor } from "./editor";
import "./manager.css";

export const metadata = { title: "管理后台", robots: { index: false } };

export default function Admin() {
  return (
    <main className="single admin-page">
      <section className="panel">
        <div className="admin-content">
          <div className="admin-heading">
            <div><ArtistName /><h1>管理后台</h1></div>
            <Link href="/"><ArrowLeft size={15} aria-hidden="true" />返回首页</Link>
          </div>
          <Account admin />
          <Editor />
        </div>
      </section>
    </main>
  );
}
