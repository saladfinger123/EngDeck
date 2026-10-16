"use client";

import { useEffect } from "react";
import { useTheme } from "next-themes";

/** Keeps the document favicon in sync with the app theme toggle. */
export function ThemeFavicon() {
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    const href = resolvedTheme === "light" ? "/vertex-icon-light.svg" : "/vertex-icon-dark.svg";
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"][data-vertex-theme="1"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      link.type = "image/svg+xml";
      link.dataset.vertexTheme = "1";
      document.head.appendChild(link);
    }
    link.href = href;
  }, [resolvedTheme]);

  return null;
}
