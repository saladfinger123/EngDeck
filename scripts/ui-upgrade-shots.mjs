import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const OUT = "/cursor/stores/bc-ac4df339-fecc-4923-a190-29b16cfb4362/media/ui-upgrade";
const BASE = "http://127.0.0.1:4317";
mkdirSync(OUT, { recursive: true });

async function shot(page, name) {
  const path = join(OUT, `${name}.png`);
  await page.waitForTimeout(400);
  await page.screenshot({ path, fullPage: false });
  console.log("wrote", path);
}

async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill("#username", "admin");
  await page.fill("#password", "admin123");
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 15000 }),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForLoadState("networkidle");
}

async function setTheme(page, theme) {
  await page.evaluate((t) => {
    localStorage.setItem("vertex.theme", t);
    document.documentElement.classList.toggle("dark", t === "dark");
    document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", t === "dark" ? "dark" : "light");
    document.documentElement.classList.add("theme-ready");
  }, theme);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(300);
}

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  headless: true,
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();

await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await setTheme(page, "light");
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await shot(page, "login-light");

await setTheme(page, "dark");
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await shot(page, "login-dark");

await setTheme(page, "light");
await login(page);
await shot(page, "dashboard");

// Prefer a project with board tasks from demo seed
await page.goto(`${BASE}/projects`, { waitUntil: "networkidle" });
const firstProject = page.locator('a[href^="/projects/"]').first();
await firstProject.click();
await page.waitForLoadState("networkidle");
// Switch to board tab if present
const boardTab = page.getByRole("link", { name: /board|看板/i }).or(page.getByRole("tab", { name: /board|看板/i })).first();
if (await boardTab.count()) {
  await boardTab.click();
  await page.waitForLoadState("networkidle");
} else {
  // query param style
  const url = page.url();
  if (!url.includes("view=")) {
    await page.goto(`${url}${url.includes("?") ? "&" : "?"}view=board`, { waitUntil: "networkidle" });
  }
}
await shot(page, "board");

// Task detail from board or tasks list
await page.goto(`${BASE}/tasks?scope=all`, { waitUntil: "networkidle" });
const taskLink = page.locator('a[href^="/tasks/"]').first();
if (await taskLink.count()) {
  await taskLink.click();
  await page.waitForLoadState("networkidle");
  await shot(page, "task-detail");
}

await page.goto(`${BASE}/docs`, { waitUntil: "networkidle" });
await shot(page, "wiki");

await browser.close();

// Mobile
const mobileBrowser = await chromium.launch({ headless: true });
const mobile = await mobileBrowser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const mpage = await mobile.newPage();
await mpage.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await mpage.evaluate(() => {
  localStorage.setItem("vertex.theme", "light");
  document.documentElement.classList.remove("dark");
});
await mpage.reload({ waitUntil: "networkidle" });
await mpage.fill("#username", "admin");
await mpage.fill("#password", "admin123");
await Promise.all([
  mpage.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 15000 }),
  mpage.click('button[type="submit"]'),
]);
await mpage.waitForLoadState("networkidle");
await shot(mpage, "mobile");
await mobileBrowser.close();

console.log("done");
