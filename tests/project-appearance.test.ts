import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { PROJECT_ICON_KEYS, isProjectIconKey, normalizeProjectColor, normalizeProjectIcon, pickNextProjectColor, projectMonogram } from "../src/lib/project-appearance.ts";

test("isProjectIconKey and normalizeProjectIcon validate and normalize curated keys", () => {
  assert.equal(PROJECT_ICON_KEYS.length, 20);
  assert.equal(isProjectIconKey("flame"), true);
  assert.equal(isProjectIconKey("unknown-icon"), false);
  assert.equal(normalizeProjectIcon("  WIND "), "wind");
  assert.equal(normalizeProjectIcon("invalid"), null);
  assert.equal(normalizeProjectIcon(null), null);
});

test("normalizeProjectColor validates hex codes", () => {
  assert.equal(normalizeProjectColor(" #0EA5E9 "), "#0ea5e9");
  assert.equal(normalizeProjectColor("#abc"), "#abc");
  assert.equal(normalizeProjectColor("blue"), null);
  assert.equal(normalizeProjectColor(""), null);
});

test("pickNextProjectColor avoids already-used colors case-insensitively and wraps cleanly", () => {
  const palette = ["#2563eb", "#0891b2", "#059669"] as const;
  assert.equal(pickNextProjectColor(["#2563EB", null], palette), "#0891b2");
  assert.equal(pickNextProjectColor(["#2563eb", "#0891b2", "#059669"], palette), "#2563eb");
  assert.equal(pickNextProjectColor(["#2563eb", "#0891b2", "#059669", "#2563eb"], palette), "#0891b2");
});

test("projectMonogram extracts uppercase prefix safely", () => {
  assert.equal(projectMonogram("epc01"), "EP");
  assert.equal(projectMonogram("demo9", 3), "DEM");
  assert.equal(projectMonogram("   "), "?");
});
