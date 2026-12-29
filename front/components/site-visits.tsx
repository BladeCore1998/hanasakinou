"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { recordVisit } from "@/services/api";
import { useSitePath } from "./skin";

export function SiteVisits() {
  const path = useSitePath();
  const params = useSearchParams();
  // A game opens on the hall's route. Sorting and other controls stay on the same page.
  const game = path === "/games" ? params.get("game") || params.get("play") : null;
  const page = game ? path + "/" + game : path;
  const lastPage = useRef<string | null>(null);

  useEffect(() => {
    if (lastPage.current === page) return;
    lastPage.current = page;
    void recordVisit().catch(() => {}); // Never retry a counter write on a missing response.
  }, [page]);

  return null;
}
