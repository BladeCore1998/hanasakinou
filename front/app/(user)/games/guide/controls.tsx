"use client";

import { Check, ChevronDown, Copy, List } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import styles from "./guide.module.css";

type Chapter = { id: string; title: ReactNode };

export function Contents({ chapters }: { chapters: Chapter[] }) {
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const headings = chapters.map(({ id }) => document.getElementById(id));
    function update() {
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1;
      const current = atEnd ? headings.length - 1 :
        headings.findLastIndex(heading => heading && heading.getBoundingClientRect().top <= 100);
      setActive(Math.max(0, current));
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [chapters]);

  return <nav className={styles.contents} aria-label="指南目录"
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (event.key === "Escape") setOpen(false); }}>
    <strong><List size={18}/>本页目录</strong>
    <button type="button" aria-expanded={open} aria-controls="chapters" onClick={() => setOpen(!open)}>
      <List size={18}/>目录<span>{chapters[active].title}</span><ChevronDown size={18}/>
    </button>
    <div id="chapters" className={styles.chapters}>
      {chapters.map(({ id, title }, i) => (
        <a key={id} href={"#" + id} aria-current={i === active ? "location" : undefined} onClick={() => setOpen(false)}>
          <span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>{title}
        </a>
      ))}
    </div>
  </nav>;
}

export function CodeSample({ language, source }: { language?: string; source: string }) {
  const [label, setLabel] = useState("复制代码");

  useEffect(() => {
    if (label === "复制代码") return;
    const timer = setTimeout(() => setLabel("复制代码"), 2200);
    return () => clearTimeout(timer);
  }, [label]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(source);
      setLabel("已复制");
    } catch {
      setLabel("请手动复制");
    }
  }

  return <div className={styles.sample}>
    <div>
      <span>{language === "js" ? "JavaScript" : language === "text" ? "文件结构" : language?.toUpperCase()}</span>
      <button type="button" onClick={copy} aria-live="polite">
        {label === "已复制" ? <Check size={15}/> : <Copy size={15}/>}{label}
      </button>
    </div>
    <pre tabIndex={0}><code>{source}</code></pre>
  </div>;
}
