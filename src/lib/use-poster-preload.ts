"use client";

import { useEffect } from "react";
import type { CatalogItem } from "@/types/bizcebu";

const MAX_POSTERS = 24;
const posters = new Map<string, HTMLImageElement>();

export function usePosterPreload(items: CatalogItem[], count = 5): void {
  useEffect(() => {
    let remaining = count;
    for (const { posterUrl } of items) {
      if (remaining <= 0) break;
      if (!posterUrl) continue;
      remaining--;

      const cached = posters.get(posterUrl);
      if (cached) {
        posters.delete(posterUrl);
        posters.set(posterUrl, cached);
        continue;
      }

      if (posters.size >= MAX_POSTERS) {
        const oldest = posters.entries().next();
        if (!oldest.done) {
          const [url, image] = oldest.value;
          image.src = "";
          posters.delete(url);
        }
      }

      const image = new Image();
      image.decoding = "async";
      image.src = posterUrl;
      posters.set(posterUrl, image);
      void image.decode().catch(() => {});
    }
  }, [items, count]);
}
