import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { execSync } from "node:child_process";
import path from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith("--")) acc.push([cur.slice(2), arr[i + 1] ?? "true"]);
    return acc;
  }, []),
);

const BASE = (args.base || "http://127.0.0.1:4317").replace(/\/$/, "");
const OUT = args.out;
if (!OUT) {
  console.error("missing --out");
  process.exit(2);
}
const LABEL = args.label || "run";
const USER = args.user || "admin";
const PASS = args.pass || "admin123";
const RUNS = Number(args.runs || 7);

function median(xs) {
  const a = [...xs].sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function summarize(samples) {
  const ok = samples.filter((s) => s.ok);
  const ms = ok.map((s) => s.ms);
  return {
    n: samples.length,
    errors: samples.length - ok.length,
    errorMessages: samples.filter((s) => !s.ok).map((s) => s.error).filter(Boolean),
    medianMs: ms.length ? median(ms) : null,
    minMs: ms.length ? Math.min(...ms) : null,
    maxMs: ms.length ? Math.max(...ms) : null,
    samples: ms,
  };
}

function sameAppPath(url, target) {
  const u = new URL(url);
  const cur = u.pathname + u.search;
  return cur === target;
}

async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.locator('input[name="username"], input#username, input[type="text"]').first().fill(USER);
  await page.locator('input[name="password"], input#password, input[type="password"]').first().fill(PASS);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 20000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
  await page.waitForLoadState("networkidle");
}

async function hardNav(page, pathname) {
  const t0 = performance.now();
  const res = await page.goto(`${BASE}${pathname}`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  const ms = performance.now() - t0;
  const status = res?.status() ?? 0;
  return { ok: !!res && res.ok(), ms, status };
}

async function softNav(page, from, to, { linkName } = {}) {
  if (!sameAppPath(page.url(), from)) {
    await page.goto(`${BASE}${from}`, { waitUntil: "networkidle" });
  }

  let locator = page.locator(`a[href="${to}"]`).first();
  if (!(await locator.count()) && linkName) {
    locator = page.getByRole("link", { name: linkName }).first();
  }

  const t0 = performance.now();
  if (await locator.count()) {
    await Promise.all([
      page.waitForFunction((target) => location.pathname + location.search === target, to, { timeout: 20000 }),
      locator.click(),
    ]);
    await page.waitForLoadState("networkidle");
    return { ok: true, ms: performance.now() - t0, status: 200, via: "link-click" };
  }

  const res = await page.goto(`${BASE}${to}`, { waitUntil: "networkidle" });
  return {
    ok: !!res && res.ok(),
    ms: performance.now() - t0,
    status: res?.status() ?? 0,
    via: "hard-fallback",
  };
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROME || "/usr/local/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(25000);

await login(page);

const scenarios = [
  {
    id: "dashboard_hard_reload",
    run: () => hardNav(page, "/"),
  },
  {
    id: "dashboard_to_projects",
    run: () => softNav(page, "/", "/projects", { linkName: /projects|项目/i }),
  },
  {
    id: "projects_to_demo",
    run: async () => {
      await page.goto(`${BASE}/projects`, { waitUntil: "networkidle" });
      const link = page.locator('a[href="/projects/PJ"]').first();
      const t0 = performance.now();
      if (await link.count()) {
        await Promise.all([page.waitForURL("**/projects/PJ", { timeout: 20000 }), link.click()]);
        await page.waitForLoadState("networkidle");
        return { ok: true, ms: performance.now() - t0, status: 200, via: "link-click" };
      }
      return hardNav(page, "/projects/PJ");
    },
  },
  {
    id: "demo_to_tasks_list",
    run: () => softNav(page, "/projects/PJ", "/projects/PJ?tab=tasks"),
  },
  {
    id: "tasks_list_to_board",
    run: () => softNav(page, "/projects/PJ?tab=tasks", "/projects/PJ?tab=tasks&view=board"),
  },
  {
    id: "board_to_timeline",
    run: () => softNav(page, "/projects/PJ?tab=tasks&view=board", "/projects/PJ?tab=tasks&view=timeline"),
  },
  {
    id: "timeline_to_calendar",
    run: () => softNav(page, "/projects/PJ?tab=tasks&view=timeline", "/projects/PJ?tab=tasks&view=calendar"),
  },
  {
    id: "calendar_to_list",
    run: () => softNav(page, "/projects/PJ?tab=tasks&view=calendar", "/projects/PJ?tab=tasks"),
  },
];

const results = {};
for (const sc of scenarios) {
  const samples = [];
  for (let i = 0; i < RUNS; i++) {
    try {
      const r = await sc.run();
      samples.push({ ...r, run: i });
    } catch (err) {
      samples.push({ ok: false, ms: 0, status: 0, run: i, error: String(err?.message || err) });
    }
  }
  results[sc.id] = {
    ...summarize(samples),
    vias: samples.map((s) => s.via).filter(Boolean),
  };
  console.log(JSON.stringify({ id: sc.id, medianMs: results[sc.id].medianMs, errors: results[sc.id].errors, vias: results[sc.id].vias }));
}

const vitals = [];
for (let i = 0; i < RUNS; i++) {
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  const v = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const paints = performance.getEntriesByType("paint");
    const lcps = performance.getEntriesByType("largest-contentful-paint");
    const resources = performance.getEntriesByType("resource");
    return {
      ttfb: nav?.responseStart ?? null,
      domContentLoaded: nav?.domContentLoadedEventEnd ?? null,
      loadEvent: nav?.loadEventEnd ?? null,
      fcp: paints.find((p) => p.name === "first-contentful-paint")?.startTime ?? null,
      lcp: lcps.at(-1)?.startTime ?? null,
      transferSize: resources.reduce((s, r) => s + (r.transferSize || 0), 0),
      encodedBodySize: resources.reduce((s, r) => s + (r.encodedBodySize || 0), 0),
      resourceCount: resources.length,
    };
  });
  vitals.push(v);
}

let loadAverage = null;
try {
  loadAverage = execSync("uptime", { encoding: "utf8" }).trim();
} catch {}

const out = {
  label: LABEL,
  base: BASE,
  at: new Date().toISOString(),
  runs: RUNS,
  cores: Number(execSync("nproc", { encoding: "utf8" }).trim()),
  loadAverage,
  claim:
    "Client soft-nav median ms for project view switches (list↔board↔timeline↔calendar) and dashboard hard reload TTFB/FCP on seeded PJ project, production next start.",
  scenarios: results,
  dashboardVitals: {
    ttfbMedian: median(vitals.map((v) => v.ttfb).filter((x) => x != null)),
    fcpMedian: median(vitals.map((v) => v.fcp).filter((x) => x != null)),
    lcpMedian: median(vitals.map((v) => v.lcp).filter((x) => x != null)),
    transferSizeMedian: median(vitals.map((v) => v.transferSize)),
    samples: vitals,
  },
};

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(out, null, 2));
console.log("WROTE", OUT);
await browser.close();
