"use client";

import { useEffect, useRef } from "react";

export interface AntigravityFieldProps {
  paused: boolean;
  calm: boolean;
  submitting: boolean;
}

type Rgb = readonly [number, number, number];

interface Particle {
  baseAngle: number;
  u: number;
  band: 0 | 1;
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

const LIGHT_STOPS: readonly Rgb[] = [
  [50, 121, 249],  // #3279F9 Royal Blue
  [124, 92, 255],  // #7C5CFF Violet
  [230, 62, 140],  // #E63E8C Magenta Rose
  [244, 81, 54],   // #F45136 Coral Vermilion
  [245, 166, 35],  // #F5A623 Warm Amber
  [50, 121, 249],  // wrap
];

const DARK_STOPS: readonly Rgb[] = [
  [77, 142, 255],  // #4D8EFF Cobalt
  [45, 212, 191],  // #2DD4BF EngDeck Agent Teal
  [155, 123, 255], // #9B7BFF Periwinkle Violet
  [255, 107, 139], // #FF6B8B Coral Rose
  [251, 191, 36],  // #FBBF24 Warm Gold
  [77, 142, 255],  // wrap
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

function sampleSpectrum(stops: readonly Rgb[], tNormalized: number): Rgb {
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
    lerp(c0[2], c1[2], frac),
  ];
}

function computeViewportMetrics(coarsePointer: boolean): ViewportMetrics {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  let count = 280;
  let rxInner = Math.max(255, width * 0.24);
  let ryInner = Math.max(260, height * 0.34);

  if (width < 640 || coarsePointer) {
    count = width < 640 ? 110 : 150;
    rxInner = Math.max(170, width * 0.43);
    ryInner = Math.max(210, height * 0.29);
  } else if (width < 1024) {
    count = 180;
    rxInner = Math.max(225, width * 0.3);
    ryInner = Math.max(235, height * 0.31);
  }

  const outerSpan = Math.max(width, height) * 0.62;
  const rxOuter = Math.max(rxInner + 180, outerSpan);
  const ryOuter = Math.max(ryInner + 150, Math.min(outerSpan, height * 0.58 + 80));

  return { width, height, dpr, rxInner, ryInner, rxOuter, ryOuter, count };
}

function buildParticles(count: number): Particle[] {
  const rng = createRng(20261128);
  const particles: Particle[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const isInnerBand = i % 3 === 0;
    const band: 0 | 1 = isInnerBand ? 0 : 1;
    const angleJitter = (rng() - 0.5) * (TAU / count) * 0.85;
    const baseAngle = ((i + 0.5) / count) * TAU + angleJitter;
    const u = isInnerBand ? 0.04 + rng() * 0.34 : 0.18 + rng() * 0.8;

    particles[i] = {
      baseAngle,
      u,
      band,
      length: isInnerBand ? 4.2 + rng() * 3.6 : 3.5 + rng() * 6.0,
      width: isInnerBand ? 1.7 + rng() * 0.7 : 1.6 + rng() * 1.0,
      angleOffset: (rng() - 0.5) * 0.26,
      driftRate: (rng() - 0.5) * 0.032,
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
}: AntigravityFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ paused, calm, submitting });
  const redrawPausedRef = useRef<(() => void) | null>(null);
  const startLoopRef = useRef<(() => void) | null>(null);

  propsRef.current = { paused, calm, submitting };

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

    function syncCanvasSize() {
      if (!canvas || !ctx) return;
      metrics = computeViewportMetrics(coarsePointerMq.matches);
      if (particles.length !== metrics.count) {
        particles = buildParticles(metrics.count);
      }
      canvas.width = Math.max(1, Math.round(metrics.width * metrics.dpr));
      canvas.height = Math.max(1, Math.round(metrics.height * metrics.dpr));
      ctx.setTransform(metrics.dpr, 0, 0, metrics.dpr, 0, 0);
    }

    function drawFrame() {
      if (!ctx) return;
      const { width, height, rxInner, ryInner, rxOuter, ryOuter } = metrics;
      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5 + focusX;
      const cy = height * 0.5 + focusY;
      const hueDrift = phase * 0.045;
      const liftOffset = liftMix * 16;

      ctx.lineCap = "round";

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const theta =
          p.baseAngle +
          phase * p.driftRate +
          Math.sin(phase * 0.42 + p.wavePhase) * 0.032;

        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);

        const wave =
          0.56 * Math.sin(phase * 0.92 + theta * 2 - p.u * 3.1) +
          0.44 * Math.sin(phase * 0.78 - theta * 3 + p.u * 2.3);

        const breathSpan = smoothstep(0, 0.22, p.u) * (5.5 + 10.5 * p.u);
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
            rippleAngle = Math.sin(theta - Math.atan2(dy, dx)) * push * 0.28;
          }
        }

        if (px < -24 || px > width + 24 || py < -24 || py > height + 24) {
          continue;
        }

        const radialEnv =
          smoothstep(0, 0.14, p.u) * (1 - smoothstep(0.74, 1, p.u));
        if (radialEnv <= 0.01) continue;

        const lightAlpha = lerp(0.34, 0.86, p.alphaScale);
        const darkAlpha = lerp(0.28, 0.76, p.alphaScale);
        const bandBoost = p.band === 0 ? 1.06 : 0.94;
        const alpha = clamp(
          radialEnv * lerp(lightAlpha, darkAlpha, themeMix) * bandBoost,
          0,
          0.92
        );

        const hueT = (theta - hueDrift) / TAU;
        const lightRgb = sampleSpectrum(LIGHT_STOPS, hueT);
        const darkRgb = sampleSpectrum(DARK_STOPS, hueT);
        const r = Math.round(lerp(lightRgb[0], darkRgb[0], themeMix));
        const g = Math.round(lerp(lightRgb[1], darkRgb[1], themeMix));
        const b = Math.round(lerp(lightRgb[2], darkRgb[2], themeMix));

        const orient =
          Math.atan2(py - cy, px - cx) +
          p.angleOffset +
          rippleAngle +
          Math.sin(phase * 0.6 + p.wavePhase) * 0.04;
        const halfLen = p.length * 0.5;
        const ox = Math.cos(orient) * halfLen;
        const oy = Math.sin(orient) * halfLen;

        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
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

    const observer = new MutationObserver(handleThemeChange);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    window.addEventListener("resize", handleResize);
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerleave", handlePointerLeave);
    window.addEventListener("blur", handlePointerLeave);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    darkMq.addEventListener("change", handleThemeChange);
    coarsePointerMq.addEventListener("change", handleResize);

    return () => {
      stopLoop();
      redrawPausedRef.current = null;
      startLoopRef.current = null;
      observer.disconnect();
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
