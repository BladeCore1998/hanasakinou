import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ArrowLeft, ArrowUp, Download, FileCode2 } from "lucide-react";
import { astToJSX, parser, RuleType } from "markdown-to-jsx/react";
import Link from "next/link";
import { CodeSample, Contents } from "./controls";
import styles from "./guide.module.css";

export const metadata = {
  title: "小游戏开发指南",
  description: "下载 HTML 小游戏示例，了解本地试玩、打包投稿和 HanaGame SDK 的存档、统计、成就与排行榜接口。",
};

const guide = "/guides/game-development.md";

export default async function GameGuide() {
  const source = await readFile(join(process.cwd(), "public", guide), "utf8");
  const nodes = parser(source, {
    disableParsingRawHTML: true,
    slugify: title => title.trim().replace(/\s+/g, "-"),
  });
  const chapters = nodes.filter(node => node.type === RuleType.heading).filter(node => node.level === 2);
  const example = nodes.find(node => node.type === RuleType.codeBlock && node.lang === "html");
  if (!chapters.length || example?.type !== RuleType.codeBlock) {
    throw new Error("小游戏开发指南需要二级标题和 HTML 示例");
  }
  const start = nodes.indexOf(chapters[0]);

  return <div className={styles.guide} id="guide">
    <header className={styles.hero}>
      <div className={styles.trail}>
        <Link href="/games"><ArrowLeft size={16}/>小游戏大厅</Link>
        <span>HanaGame SDK v1</span>
      </div>
      {astToJSX(nodes.slice(0, start), { wrapper: null })}
      <div className={styles.actions}>
        <a href={"data:text/html;charset=utf-8," + encodeURIComponent(example.text)} download="index.html">
          <FileCode2 size={18}/>下载示例 HTML
        </a>
        <a href={guide} download="小游戏开发指南.md"><Download size={17}/>下载 Markdown</a>
      </div>
    </header>
    <div className={styles.layout}>
      <Contents chapters={chapters.map(({ id, children }) => ({
        id, title: astToJSX(children, { wrapper: null }),
      }))}/>
      <article className={styles.article}>
        {astToJSX(nodes.slice(start), {
          wrapper: null,
          renderRule(next, node, _, state) {
            if (node.type !== RuleType.codeBlock) return next();
            return <CodeSample key={state.key} language={node.lang} source={node.text}/>;
          },
        })}
        <div className={styles.end}>
          <Link href="/games"><ArrowLeft size={16}/>返回小游戏大厅</Link>
          <a href="#guide">回到顶部<ArrowUp size={16}/></a>
        </div>
      </article>
    </div>
  </div>;
}
