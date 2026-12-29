"use client";

import { createContext, useContext, useSyncExternalStore } from "react";
import { useSitePath } from "../skin";

const storageKey = "hanasaki.appearance";
const changeEvent = "hanasaki:appearance";
type Theme = "day" | "night" | "pink";
const Appearance = createContext<Theme | null>(null);
let inMemory: Theme | undefined;

function readTheme(): Theme {
  if (inMemory) return inMemory;
  try {
    const value = localStorage.getItem(storageKey);
    if (value === "night" || value === "pink") return value;
  } catch { /* 禁用存储时仍可在当前页面切换 */ }
  return "day";
}

export function chooseTheme(theme: Theme) {
  try {
    localStorage.setItem(storageKey, theme);
    inMemory = undefined;
  } catch { inMemory = theme; }
  window.dispatchEvent(new Event(changeEvent));
}

function subscribe(notify: () => void) {
  window.addEventListener(changeEvent, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(changeEvent, notify);
    window.removeEventListener("storage", notify);
  };
}

export function useAppearance() {
  return useContext(Appearance);
}

/** 只包住新版前台，和页脚选择新旧版的 skin Cookie 相互独立。 */
export function Garden({ children }: { children: React.ReactNode }) {
  const path = useSitePath();
  const theme = useSyncExternalStore(subscribe, readTheme, (): Theme => "day");
  return (
    <Appearance value={theme}>
      <div className="crystal-site" data-theme={theme} data-page={path === "/" ? "home" : path.slice(1)}>
        {children}
      </div>
    </Appearance>
  );
}
