// Pins the motion increment to the reviewed token values.
// Duration numbers are seconds in src/lib/motion.ts and milliseconds in globals.css.
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const css = read("src/app/globals.css");
const motion = read("src/lib/motion.ts");
const theme = read("src/components/theme-provider.tsx");
const root = read("src/components/motion/motion-root.tsx");
const layout = read("src/app/layout.tsx");
const board = read("src/app/(app)/projects/[key]/views/board-view.tsx");
const shell = read("src/components/app-shell.tsx");
const pkg = JSON.parse(read("package.json"));
const lock = read("pnpm-lock.yaml");

const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};

const token = (name) => {
  const match = css.match(new RegExp(`${name}:\\s*([^;]+);`));
  return match?.[1]?.trim() ?? null;
};

const expectedCss = {
  "--vx-ease-arrive": "cubic-bezier(0.16, 1, 0.3, 1)",
  "--vx-ease-depart": "cubic-bezier(0.4, 0, 1, 1)",
  "--vx-duration-feedback": "160ms",
  "--vx-duration-enter": "220ms",
  "--vx-duration-stagger-item": "280ms",
  "--vx-stagger-step": "35ms",
  "--vx-stagger-cap": "340ms",
  "--vx-duration-overlay": "200ms",
  "--vx-duration-exit": "150ms",
  "--vx-duration-theme": "200ms",
  "--vx-rise": "6px",
  "--vx-lift": "-2px",
};

for (const [name, value] of Object.entries(expectedCss)) {
  check(token(name) === value, `${name} is ${token(name)}, expected ${value}`);
}

check(motion.includes("feedback: 0.16"), "motion.ts feedback must stay 0.16");
check(motion.includes("enter: 0.22"), "motion.ts enter must stay 0.22");
check(motion.includes("staggerItem: 0.28"), "motion.ts staggerItem must stay 0.28");
check(motion.includes("overlay: 0.2"), "motion.ts overlay must stay 0.2");
check(motion.includes("exit: 0.15"), "motion.ts exit must stay 0.15");
check(motion.includes("theme: 0.2"), "motion.ts theme must stay 0.2");
check(motion.includes("export const staggerStep = 0.035"), "motion.ts staggerStep must stay 0.035");
check(motion.includes("export const staggerCap = 0.34"), "motion.ts staggerCap must stay 0.34");
check(motion.includes("export const rise = 6"), "motion.ts rise must stay 6");
check(motion.includes("export const lift = -2"), "motion.ts lift must stay -2");
check(motion.includes("easeArrive = [0.16, 1, 0.3, 1]"), "motion.ts easeArrive drifted");
check(motion.includes("easeDepart = [0.4, 0, 1, 1]"), "motion.ts easeDepart drifted");

check(css.includes("html.theme-switching"), "theme crossfade must use theme-switching");
check(!css.includes("html.theme-ready"), "theme-ready must not return in globals.css");
check(css.includes(".login-scene {"), "login-scene must stay in globals.css");
check(css.includes(".vx-drag-overlay"), "vx-drag-overlay must stay");
check(css.includes(".vx-card-lift-dragging"), "vx-card-lift-dragging must stay");

check(/setTimeout\(\(\) => \{\s*root\.classList\.remove\("theme-switching"\);\s*\}, 220\)/.test(theme), "theme-switching timeout must stay 220ms");
check(theme.includes("function migrateThemeKey"), "migrateThemeKey must stay");
check(root.includes('reducedMotion="user"'), 'MotionRoot must use reducedMotion="user"');
check(root.includes("duration: duration.enter"), "MotionRoot default duration must stay duration.enter");
check(layout.includes('import { MotionRoot } from "@/components/motion/motion-root"'), "layout must import MotionRoot");
check(layout.includes("<MotionRoot>") && layout.includes("</MotionRoot>"), "layout must wrap children with MotionRoot");
check(!layout.includes("ThemeFavicon"), "layout must not take the unrelated ThemeFavicon change");
check(board.includes("vx-drag-overlay"), "board overlay must use vx-drag-overlay");
check(board.includes("vx-card-lift-dragging"), "board card must use vx-card-lift-dragging while dragging");
check(shell.includes("RefreshButton"), "top-bar panel refresh must stay");

for (const file of [
  "src/components/ui/alert-dialog.tsx",
  "src/components/ui/dialog.tsx",
  "src/components/ui/dropdown-menu.tsx",
  "src/components/ui/popover.tsx",
  "src/components/ui/select.tsx",
  "src/components/ui/sheet.tsx",
  "src/components/ui/tooltip.tsx",
]) {
  const text = read(file);
  check(text.includes("var(--vx-"), `${file} must use a vx duration token`);
  check(!text.includes("duration-100"), `${file} must not keep duration-100`);
}

check(pkg.dependencies?.motion === "^14.12.0", `package.json motion specifier is ${pkg.dependencies?.motion}`);
check(lock.includes("motion:\n        specifier: ^14.12.0\n        version: 14.12.0("), "lock must resolve motion to 14.12.0");
check(lock.includes("framer-motion@14.12.0:"), "lock must include framer-motion@14.12.0");
check(lock.includes("motion-dom@14.12.0:"), "lock must include motion-dom@14.12.0");
check(lock.includes("motion-utils@14.7.0:"), "lock must include motion-utils@14.7.0");

if (failures.length) {
  console.error(failures.map((item) => `✗ ${item}`).join("\n"));
  process.exit(1);
}
console.log(`✓ motion tokens, MotionRoot, theme 220ms timeout, and motion@14.12.0 lock`);
