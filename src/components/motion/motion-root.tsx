"use client";

import { MotionConfig } from "motion/react";
import { duration, easeArrive } from "@/lib/motion";

/** Site-wide Motion defaults. reducedMotion="user" follows the OS/browser setting. */
export function MotionRoot({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: duration.enter, ease: easeArrive }}>
      {children}
    </MotionConfig>
  );
}
