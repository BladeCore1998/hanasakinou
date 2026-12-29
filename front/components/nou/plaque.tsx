import { tree } from "@/lib/content";

/** 古树名牌，首页和「关于我」共用 */
export function Plaque() {
  return (
    <div className="nou-plaque">
      <h2>古树名牌</h2>
      <dl>
        {tree.plaque.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
      </dl>
      <p>{tree.note}</p>
    </div>
  );
}
