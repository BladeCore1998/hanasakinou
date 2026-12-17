import { Account } from "@/components/account";

export const metadata = { title: "我的账号", robots: { index: false } };

export default function AccountPage() {
  return (
    <div className="single account-page">
      <section className="panel">
        <div className="account-portrait" />
        <h1>我的账号</h1>
        <Account expanded />
      </section>
    </div>
  );
}
