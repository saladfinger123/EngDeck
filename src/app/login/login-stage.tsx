"use client";

import type * as React from "react";
import { useEffect, useRef, useState } from "react";
import { History, ListTodo, Pause, Play, Server } from "lucide-react";
import { LogoMark } from "@/components/logo-mark";
import { Button } from "@/components/ui/button";
import { AntigravityField } from "./antigravity-field";
import { LoginForm } from "./login-form";

export interface LoginStageProps {
  logo: React.ReactNode;
  topControls: React.ReactNode;
  next?: string;
  heroTitle: string;
  heroBody: string;
  cardTitle: string;
  accessNote: string;
  pauseMotionLabel: string;
  playMotionLabel: string;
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
  heroTitle,
  heroBody,
  cardTitle,
  accessNote,
  pauseMotionLabel,
  playMotionLabel,
  copyright,
  features,
}: LoginStageProps) {
  const [motionPaused, setMotionPaused] = useState(false);
  const [formFocused, setFormFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const manualToggleRef = useRef(false);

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
      <AntigravityField
        paused={motionPaused}
        calm={formFocused}
        submitting={submitting}
      />

      <header className="relative z-20 flex items-center justify-between px-5 py-4 sm:px-8 sm:py-5">
        {logo}
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            type="button"
            onClick={handleToggleMotion}
            aria-label={motionLabel}
            title={motionLabel}
          >
            {motionPaused ? (
              <Play aria-hidden="true" />
            ) : (
              <Pause aria-hidden="true" />
            )}
          </Button>
          {topControls}
        </div>
      </header>

      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div className="login-reveal-1 mb-6 flex max-w-[460px] flex-col items-center text-center sm:mb-7">
          <LogoMark className="login-stage-mark mb-3.5 size-9 sm:size-10" />
          <h1 className="font-heading text-[clamp(1.65rem,3vw,2.35rem)] leading-[1.15] font-semibold tracking-[-0.035em] text-balance">
            {heroTitle}
            <span className="login-cursor" aria-hidden="true" />
          </h1>
          <p className="mt-2.5 max-w-[40ch] text-sm leading-6 text-muted-foreground sm:text-[15px] text-balance">
            {heroBody}
          </p>
        </div>

        <section
          aria-labelledby="login-card-title"
          className="login-reveal-2 login-card w-full max-w-[408px] rounded-2xl border border-border p-6 sm:p-7"
        >
          <h2
            id="login-card-title"
            className="font-heading text-base font-semibold tracking-[-0.015em] text-foreground"
          >
            {cardTitle}
          </h2>
          <div className="mt-5">
            <LoginForm
              next={next}
              onFocusChange={setFormFocused}
              onPendingChange={setSubmitting}
            />
          </div>
          <p className="mt-5 border-t border-border/70 pt-3.5 text-center text-xs text-muted-foreground">
            {accessNote}
          </p>
        </section>
      </main>

      <footer className="login-reveal-3 relative z-10 flex flex-col items-center justify-center gap-2.5 px-5 pb-5 pt-2 text-center sm:flex-row sm:flex-wrap sm:gap-x-6 sm:gap-y-2 sm:px-8 sm:pb-6">
        <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
          {features.map(({ id, text }) => {
            const { Icon, iconClass } = FEATURE_META[id];
            return (
              <li
                key={id}
                className="flex items-center gap-1.5 text-xs text-muted-foreground whitespace-nowrap sm:text-[13px]"
              >
                <Icon className={`size-3.5 shrink-0 ${iconClass}`} aria-hidden="true" />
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
      </footer>
    </div>
  );
}
