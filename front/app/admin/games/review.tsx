"use client";

import { Hall } from "@/games/hall";
import { AdminPanel } from "../panel";

export function Review() {
  return <Hall reviewPanel={AdminPanel} />;
}
