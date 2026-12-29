"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import { looks, site } from "@/lib/content";

function Outfit({ index }: { index: number }) {
  const { width, height, name } = looks[index];
  return <Image src={`/nou/look-${index + 1}.webp`} width={width} height={height}
    alt={`${site.artist}全身立绘：${name}`} unoptimized />;
}

/** 手机保留滑动和小花切换，所有屏幕都可以查看大图。 */
export function Looks() {
  const rail = useRef<HTMLUListElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [current, setCurrent] = useState(0);
  const [selected, setSelected] = useState(0);

  function show(index: number) {
    const list = rail.current;
    if (!list || list.scrollWidth <= list.clientWidth) return;
    const view = list.getBoundingClientRect(), item = list.children[index].getBoundingClientRect();
    list.scrollBy({
      left: item.left - view.left + (item.width - view.width) / 2,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  function turn(direction: number) {
    setSelected(index => (index + direction + looks.length) % looks.length);
  }

  return (
    <section className="nou-looks" aria-label="服装展示">
      <em className="sup" lang="en">Lookbook</em>
      <h2>小浓的衣橱</h2>
      <ul ref={rail} onScroll={event => {
        const { scrollLeft, firstElementChild } = event.currentTarget;
        setCurrent(Math.round(scrollLeft / Math.max(1, firstElementChild!.clientWidth)));
      }}>
        {looks.map(({ name, when }, index) => (
          <li key={name}>
            <button type="button" aria-label={"放大查看" + name} aria-haspopup="dialog" onClick={() => {
              setSelected(index);
              dialog.current?.showModal();
            }}>
              <Outfit index={index} />
              <strong>{name}</strong>
              <small>{when}</small>
            </button>
          </li>
        ))}
      </ul>
      <div className="look-switch" role="group" aria-label="选择服装">
        {looks.map(({ name }, index) => (
          <button key={name} type="button" aria-label={"查看" + name} aria-pressed={index === current} onClick={() => show(index)} />
        ))}
      </div>
      <dialog ref={dialog} className="glass" id="outfit" aria-label="服装大图"
        onClose={() => show(selected)}
        onClick={event => {
          if (event.target !== event.currentTarget) return;
          const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
          if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
            event.currentTarget.close();
          }
        }}
        onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          event.stopPropagation();
          turn(event.key === "ArrowRight" ? 1 : -1);
        }}>
        <button type="button" className="dismiss" aria-label="关闭大图" onClick={() => dialog.current?.close()}>
          <X aria-hidden="true" />
        </button>
        <Outfit index={selected} />
        <div>
          <button type="button" aria-label="上一套" onClick={() => turn(-1)}><ChevronLeft aria-hidden="true" /></button>
          <strong aria-live="polite">{looks[selected].name} · {looks[selected].when}</strong>
          <button type="button" aria-label="下一套" onClick={() => turn(1)}><ChevronRight aria-hidden="true" /></button>
        </div>
      </dialog>
    </section>
  );
}
