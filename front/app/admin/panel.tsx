import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Suspense, type ReactNode } from "react";
import { ArtistName } from "@/components/artist-name";
import { Account } from "@/components/account";
import { Editor } from "./editor";
import "./manager.css";

export function AdminPanel({ review }: { review?: ReactNode }) {
  return (
    <main className="single admin-page">
      <section className="panel">
        <div className="admin-content">
          <div className="admin-heading">
            <div><ArtistName /><h1>{review ? "游戏审核" : "管理后台"}</h1></div>
            <Link href={review ? "/admin" : "/"}>
              <ArrowLeft size={15} aria-hidden="true" />{review ? "返回后台" : "返回首页"}
            </Link>
          </div>
          <Account admin />
          <Suspense fallback={null}><Editor review={review} /></Suspense>
        </div>
      </section>
    </main>
  );
}
