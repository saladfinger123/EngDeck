// Fails if the locale files do not define exactly the same message keys.
import { readFileSync } from "node:fs";

const load = (f) => JSON.parse(readFileSync(new URL(`../messages/${f}.json`, import.meta.url), "utf8"));
const flatten = (obj, prefix = "") =>
  Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );

const [base, ...others] = ["en", "zh-CN"];
const baseKeys = new Set(flatten(load(base)));
let failed = false;
for (const locale of others) {
  const keys = new Set(flatten(load(locale)));
  const missing = [...baseKeys].filter((k) => !keys.has(k));
  const extra = [...keys].filter((k) => !baseKeys.has(k));
  if (missing.length || extra.length) {
    failed = true;
    console.error(`✗ ${locale}: missing [${missing.join(", ")}] extra [${extra.join(", ")}]`);
  } else {
    console.log(`✓ ${locale}: ${keys.size} keys match ${base}`);
  }
}
process.exit(failed ? 1 : 0);
