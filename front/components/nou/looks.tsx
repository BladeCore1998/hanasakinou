"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { looks, site } from "@/lib/content";

/** 四身衣服。窄屏一次看一身，左右滑动或点下面的小花切换。 */
export function Looks() {
  const rail = useRef<HTMLUListElement>(null);
  const [current, setCurrent] = useState(0);

  function show(index: number) {
    const view = rail.current!.getBoundingClientRect(), item = rail.current!.children[index].getBoundingClientRect();
    rail.current!.scrollBy({
      left: item.left - view.left + (item.width - view.width) / 2,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return (
    <section className="nou-looks">
      <h2 aria-label="四身衣服">{[..."四身衣服"].map(char => <span key={char} aria-hidden="true">{char}</span>)}</h2>
      <ul ref={rail} onScroll={event => {
        const { scrollLeft, firstElementChild } = event.currentTarget;
        setCurrent(Math.round(scrollLeft / Math.max(1, firstElementChild!.clientWidth)));
      }}>
        {looks.map(({ name, when, width, height }, index) => (
          <li key={name}>
            <Image src={`/nou/look-${index + 1}.webp`} width={width} height={height} alt={`${site.artist}全身立绘：${name}`} unoptimized />
            <p><strong>{name}</strong><small>{when}</small></p>
          </li>
        ))}
      </ul>
      <div className="look-switch" role="group" aria-label="选择服装">
        {looks.map(({ name }, index) => (
          <button key={name} type="button" aria-label={"查看" + name} aria-pressed={index === current} onClick={() => show(index)} />
        ))}
      </div>
    </section>
  );
}
