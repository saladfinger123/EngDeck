"use client";

import { createContext, useCallback, useContext, useState } from "react";
import dynamic from "next/dynamic";
import type { NewTaskDefaults } from "./new-task-dialog-content";

const LazyNewTaskDialog = dynamic(
  () => import("./new-task-dialog-content").then((m) => m.NewTaskDialog),
  { ssr: false },
);

const Ctx = createContext<(d?: NewTaskDefaults) => void>(() => {});
export const useNewTask = () => useContext(Ctx);

export function NewTaskProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ open: boolean; defaults: NewTaskDefaults; nonce: number }>({ open: false, defaults: {}, nonce: 0 });
  const open = useCallback((defaults: NewTaskDefaults = {}) => setState((s) => ({ open: true, defaults, nonce: s.nonce + 1 })), []);
  return (
    <Ctx.Provider value={open}>
      {children}
      {state.nonce > 0 && (
        <LazyNewTaskDialog
          key={state.nonce}
          open={state.open}
          defaults={state.defaults}
          onOpenChange={(o) => setState((s) => ({ ...s, open: o }))}
        />
      )}
    </Ctx.Provider>
  );
}
