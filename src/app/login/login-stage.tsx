"use client";

import type * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { History, ListTodo, Pause, Play, Server } from "lucide-react";
import { AntigravityField } from "./antigravity-field";
import { LoginForm } from "./login-form";

export interface LoginStageProps {
  logo: React.ReactNode;
  topControls: React.ReactNode;
  next?: string;
  initialUsername?: string;
  heroTitle: string;
  heroBody: string;
  cardTitle: string;
  accessNote: string;
  pauseMotionLabel: string;
  playMotionLabel: string;
  skipToSignInLabel: string;
  copyright: string;
  features: Array<{ id: "handoffs" | "docs" | "mcp"; text: string }>;
}

const FEATURE_META = {
  handoffs: { Icon: ListTodo, iconClass: "text-primary" },
  docs: { Icon: History, iconClass: "text-primary" },
  mcp: { Icon: Server, iconClass: "text-agent" },
} as const;

export function LoginStage({
  logo,
  topControls,
  next,
  initialUsername,
  heroTitle,
  heroBody,
  cardTitle,
  accessNote,
  pauseMotionLabel,
  playMotionLabel,
  skipToSignInLabel,
  copyright,
  features,
}: LoginStageProps) {
  const [motionPaused, setMotionPaused] = useState(false);
  const [formFocused, setFormFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const manualToggleRef = useRef(false);

  const headerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const excludeRefs = useMemo(
    () => [headerRef, contentRef, footerRef],
    []
  );

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!manualToggleRef.current) {
      setMotionPaused(mq.matches);
    }
    const handleChange = (event: MediaQueryListEvent) => {
      if (!manualToggleRef.current) {
        setMotionPaused(event.matches);
      }
    };
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, []);

  function handleToggleMotion() {
    manualToggleRef.current = true;
    setMotionPaused((prev) => !prev);
  }

  const motionLabel = motionPaused ? playMotionLabel : pauseMotionLabel;

  return (
    <div
      className="login-scene relative flex min-h-svh flex-col justify-between overflow-x-clip text-foreground"
      data-motion-paused={motionPaused ? "true" : undefined}
      data-submitting={submitting ? "true" : undefined}
    >
      <a
        href="#username"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3.5 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-md focus:ring-2 focus:ring-ring"
      >
        {skipToSignInLabel}
      </a>

      <AntigravityField
        paused={motionPaused}
        calm={formFocused}
        submitting={submitting}
        excludeRefs={excludeRefs}
      />

      <header
        ref={headerRef}
        className="relative z-20 flex items-center justify-between px-5 py-4 sm:px-8 sm:py-5"
      >
        {logo}
        <div className="flex items-center gap-1.5">{topControls}</div>
      </header>

      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div
          ref={contentRef}
          className="flex w-full max-w-[460px] flex-col items-center"
        >
          <div className="login-reveal-1 mb-7 flex flex-col items-center text-center sm:mb-8">
            <h1 className="login-hero-title font-heading text-[clamp(1.75rem,3.2vw,2.55rem)] leading-[1.15] font-medium tracking-[-0.025em] text-balance">
              {heroTitle}
            </h1>
            <p className="mt-3 max-w-[40ch] text-sm leading-6 text-muted-foreground sm:text-[15px] text-balance">
              {heroBody}
            </p>
          </div>

          <section
            aria-labelledby="login-card-title"
            className="login-reveal-2 login-card w-full max-w-[396px] rounded-2xl p-6 sm:p-7"
          >
            <h2 id="login-card-title" className="sr-only">
              {cardTitle}
            </h2>
            <LoginForm
              next={next}
              initialUsername={initialUsername}
              onFocusChange={setFormFocused}
              onPendingChange={setSubmitting}
            />
            <p className="mt-5 border-t border-border/70 pt-3.5 text-center text-xs leading-5 text-muted-foreground">
              {accessNote}
            </p>
          </section>
        </div>
      </main>

      <footer
        ref={footerRef}
        className="login-reveal-3 relative z-10 flex flex-col items-center justify-center gap-2.5 px-5 pb-5 pt-2 text-center sm:flex-row sm:flex-wrap sm:gap-x-5 sm:gap-y-2 sm:px-8 sm:pb-6"
      >
        <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
          {features.map(({ id, text }) => {
            const { Icon, iconClass } = FEATURE_META[id];
            return (
              <li
                key={id}
                className="flex items-center gap-1.5 text-xs text-muted-foreground whitespace-nowrap sm:text-[13px]"
              >
                <Icon
                  className={`size-3.5 shrink-0 ${iconClass}`}
                  aria-hidden="true"
                />
                <span>{text}</span>
              </li>
            );
          })}
        </ul>
        <span
          className="hidden h-3 w-px bg-border sm:inline-block"
          aria-hidden="true"
        />
        <p className="text-xs text-muted-foreground">&copy; {copyright}</p>
        <button
          type="button"
          onClick={handleToggleMotion}
          aria-label={motionLabel}
          title={motionLabel}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {motionPaused ? (
            <Play className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Pause className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{motionLabel}</span>
        </button>
      </footer>
    </div>
  );
}
