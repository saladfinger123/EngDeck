/** Returns an app-internal href to intercept when leaving a dirty doc editor, or null to let the browser handle it. */
export function getInterceptedNavHref({
  href,
  target,
  hasDownload,
  currentHref,
}: {
  href: string | null;
  target: string | null;
  hasDownload: boolean;
  currentHref: string;
}): string | null {
  if (!href || hasDownload) return null;
  if (target && target !== "_self") return null;
  let next: URL;
  let cur: URL;
  try {
    cur = new URL(currentHref);
    next = new URL(href, cur);
  } catch {
    return null;
  }
  if (next.protocol !== "http:" && next.protocol !== "https:") return null;
  if (next.origin !== cur.origin) return null;
  if (next.pathname === cur.pathname && next.search === cur.search) return null;
  return `${next.pathname}${next.search}${next.hash}`;
}
