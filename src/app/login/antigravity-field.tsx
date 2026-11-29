"use client";

import type * as React from "react";
import { useEffect, useLayoutEffect, useRef } from "react";

export interface AntigravityFieldProps {
  paused: boolean;
  calm: boolean;
  submitting: boolean;
  excludeRefs?: ReadonlyArray<React.RefObject<HTMLElement | null>>;
}

type Oklch = readonly [number, number, number];
type Rgb = readonly [number, number, number];

interface Particle {
  baseAngle: number;
  u: number;
  band: 0 | 1 | 2;
  length: number;
  width: number;
  angleOffset: number;
  driftRate: number;
  wavePhase: number;
  alphaScale: number;
}

interface ViewportMetrics {
  width: number;
  height: number;
  dpr: number;
  rxInner: number;
  ryInner: number;
  rxOuter: number;
  ryOuter: number;
  count: number;
}

interface PaddedBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const LIGHT_STOPS: readonly Oklch[] = [
  [0.54, 0.21, 258], // Engineering Blue
  [0.61, 0.14, 184], // Agent Teal
  [0.55, 0.20, 256], // Engineering Blue
  [0.57, 0.21, 296], // Precision Indigo
  [0.63, 0.18, 18],  // Coral Vermilion
  [0.73, 0.16, 68],  // Calibrated Amber
  [0.63, 0.18, 18],  // Coral Vermilion
  [0.57, 0.21, 296], // Precision Indigo
  [0.54, 0.21, 258], // wrap
];

const DARK_STOPS: readonly Oklch[] = [
  [0.68, 0.19, 256], // Luminous Cobalt
  [0.79, 0.14, 182], // Luminous Agent Teal
  [0.69, 0.18, 254], // Luminous Cobalt
  [0.71, 0.18, 294], // Luminous Indigo
  [0.73, 0.17, 16],  // Luminous Coral
  [0.82, 0.16, 74],  // Luminous Amber
  [0.73, 0.17, 16],  // Luminous Coral
  [0.71, 0.18, 294], // Luminous Indigo
  [0.68, 0.19, 256], // wrap
];

const TAU = Math.PI * 2;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function detectDarkMode(): boolean {
  if (typeof document === "undefined") return false;
  const { classList } = document.documentElement;
  if (classList.contains("dark")) return true;
  if (classList.contains("light")) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function linearToSrgb(channel: number): number {
  const c = clamp(channel, 0, 1);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function oklchToRgb(L: number, C: number, hueDeg: number): Rgb {
  const hRad = (hueDeg * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const rLin = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;

  return [
    Math.round(linearToSrgb(rLin) * 255),
    Math.round(linearToSrgb(gLin) * 255),
    Math.round(linearToSrgb(bLin) * 255),
  ];
}

function lerpHue(h0: number, h1: number, t: number): number {
  const dh = ((h1 - h0 + 540) % 360) - 180;
  return (h0 + dh * t + 360) % 360;
}

function sampleOklchSpectrum(stops: readonly Oklch[], tNormalized: number): Oklch {
  const wrapped = ((tNormalized % 1) + 1) % 1;
  const segments = stops.length - 1;
  const scaled = wrapped * segments;
  const index = Math.min(segments - 1, Math.floor(scaled));
  const frac = scaled - index;
  const c0 = stops[index];
  const c1 = stops[index + 1];
  return [
    lerp(c0[0], c1[0], frac),
    lerp(c0[1], c1[1], frac),
    lerpHue(c0[2], c1[2], frac),
  ];
}

function computeViewportMetrics(coarsePointer: boolean): ViewportMetrics {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  let count = 480;
  let rxInner = Math.max(220, width * 0.19);
  let ryInner = Math.max(210, height * 0.25);

  if (width < 640 || coarsePointer) {
    count = 140;
    rxInner = Math.max(145, width * 0.36);
    ryInner = Math.max(190, height * 0.24);
  } else if (width < 1024) {
    count = 280;
    rxInner = Math.max(195, width * 0.24);
    ryInner = Math.max(200, height * 0.25);
  }

  const outerSpan = Math.max(width, height) * 0.62;
  const rxOuter = Math.max(rxInner + 180, outerSpan);
  const ryOuter = Math.max(ryInner + 150, Math.min(outerSpan, height * 0.58 + 70));

  return { width, height, dpr, rxInner, ryInner, rxOuter, ryOuter, count };
}

function buildParticles(count: number): Particle[] {
  const rng = createRng(20261128);
  const particles: Particle[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const slot = i % 20;
    const band: 0 | 1 | 2 = slot < 5 ? 0 : slot < 14 ? 1 : 2;
    const angleJitter = (rng() - 0.5) * (TAU / count) * 0.85;
    const baseAngle = ((i + 0.5) / count) * TAU + angleJitter;

    let u: number;
    let length: number;
    let width: number;
    if (band === 0) {
      u = 0.02 + rng() * 0.26;
      length = 3.0 + rng() * 2.2;
      width = 1.6 + rng() * 0.5;
    } else if (band === 1) {
      u = 0.16 + rng() * 0.52;
      length = 5.0 + rng() * 4.2;
      width = 1.8 + rng() * 0.7;
    } else {
      u = 0.48 + rng() * 0.5;
      length = 3.8 + rng() * 3.7;
      width = 1.3 + rng() * 0.6;
    }

    particles[i] = {
      baseAngle,
      u,
      band,
      length,
      width,
      angleOffset: (rng() - 0.5) * 0.09,
      driftRate: (rng() - 0.5) * 0.028,
      wavePhase: rng() * TAU,
      alphaScale: 0.4 + rng() * 0.6,
    };
  }

  return particles;
}

export function AntigravityField({
  paused,
  calm,
  submitting,
  excludeRefs,
}: AntigravityFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ paused, calm, submitting });
  const excludeRefsRef = useRef(excludeRefs);
  const redrawPausedRef = useRef<(() => void) | null>(null);
  const startLoopRef = useRef<(() => void) | null>(null);
  const measureExclusionsRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    propsRef.current = { paused, calm, submitting };
    excludeRefsRef.current = excludeRefs;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const finePointerMq = window.matchMedia("(pointer: fine)");
    const coarsePointerMq = window.matchMedia("(pointer: coarse)");
    const darkMq = window.matchMedia("(prefers-color-scheme: dark)");

    let metrics = computeViewportMetrics(coarsePointerMq.matches);
    let particles = buildParticles(metrics.count);
    let exclusionBoxes: PaddedBox[] = [];

    let rafId = 0;
    let lastTs = 0;
    let phase = 0;
    let timeScale = propsRef.current.calm ? 0.28 : 1;
    let liftMix = propsRef.current.submitting ? 1 : 0;

    let targetDark = detectDarkMode() ? 1 : 0;
    let themeMix = targetDark;

    let pointerActive = false;
    let pointerX = metrics.width * 0.5;
    let pointerY = metrics.height * 0.5;
    let pointerInfluence = 0;
    let focusX = 0;
    let focusY = 0;

    function measureExclusions() {
      const refs = excludeRefsRef.current;
      if (!refs || refs.length === 0) {
        exclusionBoxes = [];
        return;
      }
      const nextBoxes: PaddedBox[] = [];
      const contentPad = metrics.width >= 640 ? 36 : 22;

      for (let i = 0; i < refs.length; i++) {
        const el = refs[i]?.current;
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) continue;

        const tag = el.tagName;
        const pad = tag === "HEADER" ? 14 : tag === "FOOTER" ? 20 : contentPad;
        nextBoxes.push({
          left: rect.left - pad,
          top: rect.top - pad,
          right: rect.right + pad,
          bottom: rect.bottom + pad,
        });
      }
      exclusionBoxes = nextBoxes;
    }

    measureExclusionsRef.current = measureExclusions;

    function syncCanvasSize() {
      if (!canvas || !ctx) return;
      metrics = computeViewportMetrics(coarsePointerMq.matches);
      if (particles.length !== metrics.count) {
        particles = buildParticles(metrics.count);
      }
      canvas.width = Math.max(1, Math.round(metrics.width * metrics.dpr));
      canvas.height = Math.max(1, Math.round(metrics.height * metrics.dpr));
      ctx.setTransform(metrics.dpr, 0, 0, metrics.dpr, 0, 0);
      measureExclusions();
    }

    function drawFrame() {
      if (!ctx) return;
      const { width, height, rxInner, ryInner, rxOuter, ryOuter } = metrics;
      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5 + focusX;
      const cy = height * 0.5 + focusY;
      const hueDrift = phase * 0.042;
      const liftOffset = liftMix * 16;

      ctx.lineCap = "round";

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const theta =
          p.baseAngle +
          phase * p.driftRate +
          Math.sin(phase * 0.42 + p.wavePhase) * 0.028;

        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);

        const wave =
          0.56 * Math.sin(phase * 0.92 + theta * 2 - p.u * 3.1) +
          0.44 * Math.sin(phase * 0.78 - theta * 3 + p.u * 2.3);

        const breathSpan = smoothstep(0, 0.22, p.u) * (5 + 10 * p.u);
        const rawBreath = wave * breathSpan;
        const safeBreath = p.u < 0.16 ? Math.max(-p.u * 18, rawBreath) : rawBreath;

        const rx = lerp(rxInner, rxOuter, p.u) + safeBreath + liftOffset;
        const ry = lerp(ryInner, ryOuter, p.u) + safeBreath + liftOffset;

        let px = cx + cosT * rx;
        let py = cy + sinT * ry;
        let rippleAngle = 0;

        if (pointerInfluence > 0.005) {
          const dx = px - pointerX;
          const dy = py - pointerY;
          const dist = Math.hypot(dx, dy);
          if (dist < 170 && dist > 0.001) {
            const push = smoothstep(170, 0, dist) * pointerInfluence;
            const invDist = 1 / dist;
            px += dx * invDist * push * 22;
            py += dy * invDist * push * 22;
            rippleAngle = Math.sin(theta - Math.atan2(dy, dx)) * push * 0.22;
          }
        }

        if (px < -24 || px > width + 24 || py < -24 || py > height + 24) {
          continue;
        }

        const extent = p.length * 0.5 + p.width * 0.5 + 1.5;
        let minMaskDist = Infinity;
        for (let j = 0; j < exclusionBoxes.length; j++) {
          const box = exclusionBoxes[j];
          const ex =
            px < box.left ? box.left - px : px > box.right ? px - box.right : 0;
          const ey =
            py < box.top ? box.top - py : py > box.bottom ? py - box.bottom : 0;
          const d = Math.hypot(ex, ey) - extent;
          if (d <= 0) {
            minMaskDist = 0;
            break;
          }
          if (d < minMaskDist) {
            minMaskDist = d;
          }
        }
        if (minMaskDist <= 0) continue;

        const maskFeather =
          minMaskDist < 36 ? smoothstep(0, 36, minMaskDist) : 1;
        const radialEnv =
          smoothstep(0, 0.12, p.u) * (1 - smoothstep(0.76, 1, p.u));
        const envelope = radialEnv * maskFeather;
        if (envelope <= 0.01) continue;

        const lightAlpha = lerp(0.42, 0.9, p.alphaScale);
        const darkAlpha = lerp(0.48, 0.94, p.alphaScale);
        const bandBoost = p.band === 1 ? 1.04 : p.band === 0 ? 0.98 : 0.88;
        const alpha = clamp(
          envelope * lerp(lightAlpha, darkAlpha, themeMix) * bandBoost,
          0,
          0.95
        );

        const hueT = (theta - hueDrift) / TAU;
        const lightOklch = sampleOklchSpectrum(LIGHT_STOPS, hueT);
        let rgb: Rgb;
        if (themeMix <= 0.001) {
          rgb = oklchToRgb(lightOklch[0], lightOklch[1], lightOklch[2]);
        } else {
          const darkOklch = sampleOklchSpectrum(DARK_STOPS, hueT);
          if (themeMix >= 0.999) {
            rgb = oklchToRgb(darkOklch[0], darkOklch[1], darkOklch[2]);
          } else {
            rgb = oklchToRgb(
              lerp(lightOklch[0], darkOklch[0], themeMix),
              lerp(lightOklch[1], darkOklch[1], themeMix),
              lerpHue(lightOklch[2], darkOklch[2], themeMix)
            );
          }
        }

        const orient =
          Math.atan2(py - cy, px - cx) +
          p.angleOffset +
          rippleAngle +
          Math.sin(phase * 0.6 + p.wavePhase) * 0.03;
        const halfLen = p.length * 0.5;
        const ox = Math.cos(orient) * halfLen;
        const oy = Math.sin(orient) * halfLen;

        ctx.strokeStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = p.width;
        ctx.beginPath();
        ctx.moveTo(px - ox, py - oy);
        ctx.lineTo(px + ox, py + oy);
        ctx.stroke();
      }
    }

    function step(ts: number) {
      rafId = 0;
      if (document.hidden || propsRef.current.paused) {
        return;
      }

      const rawDt = lastTs === 0 ? 1 / 60 : (ts - lastTs) / 1000;
      lastTs = ts;
      const dt = clamp(rawDt, 0, 0.05);

      const { calm: isCalm, submitting: isSubmitting } = propsRef.current;

      const targetScale = isCalm ? 0.28 : 1;
      timeScale = lerp(timeScale, targetScale, 1 - Math.exp(-8 * dt));
      phase += dt * timeScale;

      const targetLift = isSubmitting ? 1 : 0;
      liftMix = lerp(liftMix, targetLift, 1 - Math.exp(-6 * dt));

      if (Math.abs(themeMix - targetDark) > 0.002) {
        const stepSize = dt / 0.24;
        if (themeMix < targetDark) {
          themeMix = Math.min(targetDark, themeMix + stepSize);
        } else {
          themeMix = Math.max(targetDark, themeMix - stepSize);
        }
      } else {
        themeMix = targetDark;
      }

      const pullScale = isCalm ? 0.5 : 1;
      const maxOffsetX = metrics.width * 0.11 * pullScale;
      const maxOffsetY = metrics.height * 0.11 * pullScale;
      const targetFocusX = pointerActive
        ? clamp(
            (pointerX - metrics.width * 0.5) * 0.24 * pullScale,
            -maxOffsetX,
            maxOffsetX
          )
        : 0;
      const targetFocusY = pointerActive
        ? clamp(
            (pointerY - metrics.height * 0.5) * 0.24 * pullScale,
            -maxOffsetY,
            maxOffsetY
          )
        : 0;

      const damping = 1 - Math.pow(1 - 0.055, dt * 60);
      focusX = lerp(focusX, targetFocusX, damping);
      focusY = lerp(focusY, targetFocusY, damping);

      const targetInfluence = pointerActive ? (isCalm ? 0.5 : 1) : 0;
      pointerInfluence = lerp(
        pointerInfluence,
        targetInfluence,
        1 - Math.exp(-7 * dt)
      );

      drawFrame();
      rafId = window.requestAnimationFrame(step);
    }

    function stopLoop() {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTs = 0;
    }

    function startLoop() {
      if (propsRef.current.paused || document.hidden) {
        stopLoop();
        drawFrame();
        return;
      }
      if (rafId === 0) {
        lastTs = 0;
        rafId = window.requestAnimationFrame(step);
      }
    }

    function redrawPaused() {
      themeMix = targetDark;
      liftMix = propsRef.current.submitting ? 1 : 0;
      drawFrame();
    }

    redrawPausedRef.current = redrawPaused;
    startLoopRef.current = startLoop;

    function handleResize() {
      syncCanvasSize();
      if (propsRef.current.paused || document.hidden) {
        redrawPaused();
      }
    }

    function handleExclusionResize() {
      measureExclusions();
      if (propsRef.current.paused || document.hidden) {
        redrawPaused();
      }
    }

    function handleThemeChange() {
      targetDark = detectDarkMode() ? 1 : 0;
      if (propsRef.current.paused || document.hidden) {
        themeMix = targetDark;
        drawFrame();
      }
    }

    function handlePointerMove(event: PointerEvent) {
      if (!finePointerMq.matches || event.pointerType === "touch") return;
      pointerActive = true;
      pointerX = event.clientX;
      pointerY = event.clientY;
    }

    function handlePointerLeave() {
      pointerActive = false;
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    }

    syncCanvasSize();
    if (propsRef.current.paused || document.hidden) {
      redrawPaused();
    } else {
      startLoop();
    }

    const themeObserver = new MutationObserver(handleThemeChange);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    const resizeObserver = new ResizeObserver(handleExclusionResize);
    if (excludeRefsRef.current) {
      for (let i = 0; i < excludeRefsRef.current.length; i++) {
        const el = excludeRefsRef.current[i]?.current;
        if (el) resizeObserver.observe(el);
      }
    }
    resizeObserver.observe(document.body);

    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) handleExclusionResize();
    });

    window.addEventListener("resize", handleResize);
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerleave", handlePointerLeave);
    window.addEventListener("blur", handlePointerLeave);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    darkMq.addEventListener("change", handleThemeChange);
    coarsePointerMq.addEventListener("change", handleResize);

    return () => {
      cancelled = true;
      stopLoop();
      redrawPausedRef.current = null;
      startLoopRef.current = null;
      measureExclusionsRef.current = null;
      themeObserver.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerleave", handlePointerLeave);
      window.removeEventListener("blur", handlePointerLeave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      darkMq.removeEventListener("change", handleThemeChange);
      coarsePointerMq.removeEventListener("change", handleResize);
    };
  }, []);

  useEffect(() => {
    measureExclusionsRef.current?.();
  }, [excludeRefs]);

  useEffect(() => {
    if (paused) {
      redrawPausedRef.current?.();
    } else {
      startLoopRef.current?.();
    }
  }, [paused]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="login-field-canvas pointer-events-none fixed inset-0 z-0 size-full"
    />
  );
}
