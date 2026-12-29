"use client";

import Image from "next/image";
import { useSyncExternalStore } from "react";
import { hours, site } from "@/lib/content";

const days = "日一二三四五六";

/** 每 10 秒看一次钟，跨到下一分钟才重新渲染 */
function watchClock(changed: () => void) {
  const timer = setInterval(changed, 10_000);
  return () => clearInterval(timer);
}

/** 14 是「下午两点」，19.5 是「晚上七点半」 */
function spoken(hour: number) {
  const part = hour < 6 ? "凌晨" : hour < 12 ? "上午" : hour < 13 ? "中午" : hour < 18 ? "下午" : "晚上";
  const name = ["十二", "一", "两", "三", "四", "五", "六", "七", "八", "九", "十", "十一"][Math.floor(hour) % 12];
  return part + name + "点" + (hour % 1 ? "半" : "");
}
const clock = (hour: number) => Math.floor(hour) + ":" + (hour % 1 ? "30" : "00");

/** day 是周几（0 是周日），hour 是北京时间几点，带小数 */
function status(day: number, hour: number) {
  const { slots } = hours;
  const opening = spoken(slots[0].from);
  if (day === 1) return `今天周一，小树定休。明天${opening}再来。`;
  const today = "今天周" + days[day];
  if (slots.some(slot => hour >= slot.from && hour < slot.to)) return today + "，平时这会儿正在播，进去看看。";
  const next = slots.findIndex(slot => hour < slot.from);
  if (next < 0) return today + (day === 0 ? "，播完了。明天周一定休。" : `，播完了。明天${opening}再开。`);
  if (!next) return `${today}，平时${opening}开播。`;
  return `${today}，${slots[next - 1].name}收了，平时${spoken(slots[next].from)}再开。`;
}

export function Hours() {
  // 网页构建时不知道访客几点打开，先给一句通用的话。
  const minute = useSyncExternalStore(watchClock, () => Math.floor(Date.now() / 60_000), () => 0);
  const beijing = minute + 8 * 60;
  const today = minute ? (Math.floor(beijing / 1440) + 4) % 7 : -1;

  return (
    <section className="nou-hours" id="nou-hours" aria-labelledby="hours-heading" tabIndex={-1}>
      <div>
        <em className="sup" lang="en">Live schedule</em>
        <h2 id="hours-heading">直播日程</h2>
        <p className="nou-status">{minute ? status(today, (beijing % 1440) / 60) : "周二到周日开门。"}</p>
        <dl>
          {hours.slots.map(({ name, from, to }) => (
            <div key={name}><dt>{name}</dt><dd>{clock(from)}–{clock(to)}</dd></div>
          ))}
        </dl>
        <p>{hours.note}</p>
        <p className="nou-actions">
          <a className="nou-button" href={site.liveUrl} target="_blank" rel="noopener noreferrer">
            进入直播间
          </a>
          <a className="nou-more" href={site.scheduleUrl} target="_blank" rel="noopener noreferrer">看本周日程表</a>
        </p>
      </div>
      <div className="nou-shop">
        <Image src="/nou/monday.webp" width={680} height={374} alt="" unoptimized />
        <ol className="nou-noren" aria-label="一周里哪天开门">
          {[1, 2, 3, 4, 5, 6, 0].map(day => (
            <li key={day} aria-current={day === today ? "date" : undefined}>
              <b><span className="nou-sr">周</span>{days[day]}</b>
              <small>{day === 1 ? "定休" : "开门"}</small>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
