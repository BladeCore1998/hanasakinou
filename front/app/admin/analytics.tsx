"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Retry } from "@/components/account";
import { useAnalytics, type VisitPeriod } from "@/services/api";
import "./analytics.css";

const format = (n: number | null) => n === null ? "—" : n.toLocaleString("zh-CN");
const shortDate = (date: string) => date.slice(5).replace("-", "/");
const periods = [["7d","近 7 天"],["30d","近 30 天"],["all","全部"]] as const;

function aggregate(days: {date:string; visits:number|null}[], length: 4 | 7) {
  const totals = new Map<string,number>();
  for (const {date,visits} of days) {
    const key = date.slice(0,length);
    totals.set(key, (totals.get(key) ?? 0) + (visits ?? 0));
  }
  return Array.from(totals, ([date,visits]) => ({date,visits}));
}

export default function Analytics({ username }: { username: string }) {
  const [period, setPeriod] = useState<VisitPeriod>("7d");
  const {data, error, mutate, isValidating} = useAnalytics(username, period);
  const [month, setMonth] = useState("");
  const [selected, setSelected] = useState("");
  if (error) return <Retry onRetry={() => mutate()} />;
  if (!data) return <p role="status">正在读取访问数据…</p>;

  const days = data.daily;
  const today = days[days.length-1];
  const months = days.length > 31 ? aggregate(days, 7) : [];
  const monthly = months.find(item => item.date === month);
  const unit = monthly || !months.length ? "日" : months.length > 36 ? "年" : "月";
  const bars = monthly ? days.filter(day => day.date.startsWith(month)) :
    unit === "年" ? aggregate(months, 4) : unit === "月" ? months : days;
  const focus = bars.find(bar => bar.date === selected) ?? bars[bars.length-1];
  const intervals = unit === "月" ? 3 : bars.length <= 7 ? 6 : 4;
  const labels = new Set(Array.from({length:intervals+1}, (_,i) => Math.round(i*(bars.length-1)/intervals)));
  const total = monthly?.visits ?? data.period_visits;
  const caption = period === "all" ? monthly?.date ?? "全部时间" :
    shortDate(days[0].date)+" – "+shortDate(today.date);
  const peak = Math.max(...bars.map(bar => bar.visits ?? 0));
  const step = Math.max(1, Math.ceil(peak / 4));
  const ticks = [4, 3, 2, 1, 0].map(n => n * step);
  const metrics = [
    {label:"全站累计访问", value:data.visits},
    {label:"今日访问", value:today.visits},
    {label:"昨日访问", value:days[days.length-2]?.visits ?? null},
  ];

  return <section className="analytics" aria-label="数据分析">
    <div className="analytics-heading">
      <div><h2>访问概览</h2><p>北京时间 · 每分钟更新</p></div>
      <button className="subtle" disabled={isValidating} onClick={() => void mutate()}>
        <RefreshCw size={15} aria-hidden/>刷新数据
      </button>
    </div>
    <dl className="analytics-metrics">
      {metrics.map(({label,value}) => <div key={label}>
        <dt>{label}</dt><dd>{format(value)}</dd>
      </div>)}
    </dl>
    <div className="visit-trend">
      <div className="analytics-heading">
        <div><h3>每{unit}访问趋势</h3>
          <p>{caption} · 共 {format(total)} 次</p>
        </div>
        <div className="trend-range" role="group" aria-label="统计范围">
          {periods.map(([key,label]) => <button key={key} aria-pressed={key === period}
            onClick={() => {setPeriod(key); setMonth(""); setSelected("");}}>{label}</button>)}
        </div>
      </div>
      <div className="trend-readout" aria-live="polite">
        <time dateTime={focus.date}>{focus.date}</time>
        <strong>{focus.visits === null ? "暂无记录" : format(focus.visits)+" 次访问"}</strong>
        {months.length > 0 && <select aria-label="按月查看每日明细" value={month}
          onChange={event=>{setMonth(event.target.value);setSelected("");}}>
          <option value="">全部时间</option>
          {months.slice().reverse().map(item=><option key={item.date} value={item.date}>{item.date} 每日明细</option>)}
        </select>}
      </div>
      <div className="trend-chart">
        <div className="trend-scale" aria-hidden>
          {ticks.map(tick => <span key={tick}>{format(tick)}</span>)}
        </div>
        <div className="trend-days" role="group" aria-label={"按"+unit+"查看访问次数"}>
          {bars.map(({date,visits},i) => <button key={date}
            aria-label={date+"，"+(visits === null ? "暂无记录" : format(visits)+" 次访问")}
            aria-pressed={date === focus.date}
            onMouseEnter={() => setSelected(date)} onFocus={() => setSelected(date)}
            onClick={() => setSelected(date)}>
            {visits === null ? <span className="trend-missing">—</span> :
              <span className="trend-bar" style={{height:(visits / ticks[0] * 100)+"%",minHeight:visits ? 3 : 0}}/>}
            {labels.has(i) &&
              <span className="trend-date">{unit !== "日" ? date : date === today.date ? "今天" : shortDate(date)}</span>}
          </button>)}
        </div>
      </div>
      <p className="hint">统计前台页面浏览次数，重复访问和刷新均计入。{days[0].visits === null && "「—」表示当日尚无统计记录。"}</p>
      {!monthly && data.undated_visits > 0 && <p className="hint">
        累计数包含 {format(data.undated_visits)} 次早期访问，因缺少日期未计入趋势图。
      </p>}
    </div>
  </section>;
}
