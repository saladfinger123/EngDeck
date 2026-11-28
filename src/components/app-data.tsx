"use client";

import { createContext, useContext } from "react";
import type { TaskMeta } from "@/server/services/meta";

export type Me = {
  id: number;
  username: string;
  displayName: string;
  avatarColor: string | null;
  role: "super_admin" | "employee";
  locale: string | null;
  theme: string | null;
};

export type PickerUser = { id: number; username: string; displayName: string; avatarColor: string | null; departmentName?: string | null };
export type PickerProject = { id: number; key: string; name: string; color: string | null; icon?: string | null; canManage?: boolean };

type AppData = { me: Me; meta: TaskMeta; users: PickerUser[]; projects: PickerProject[] };

const Ctx = createContext<AppData | null>(null);

export function AppDataProvider({ value, children }: { value: AppData; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppData() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAppData must be used within AppDataProvider");
  return v;
}

export function useOptionalAppData() {
  return useContext(Ctx);
}
