"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { HoursPanel } from "./hours-panel";
import type { MembersPanel } from "./members-panel";
import type { MilestonesPanel } from "./milestones-panel";
import type { ProjectDocs } from "./project-docs";
import type { ProjectLabels } from "./project-labels";
import type { ProjectSettings } from "./project-settings";

const loading = () => <div className="h-40 animate-pulse rounded-lg bg-muted/40" aria-hidden />;

const Hours = dynamic(() => import("./hours-panel").then((m) => m.HoursPanel), { loading });
const Members = dynamic(() => import("./members-panel").then((m) => m.MembersPanel), { loading });
const Milestones = dynamic(() => import("./milestones-panel").then((m) => m.MilestonesPanel), { loading });
const Docs = dynamic(() => import("./project-docs").then((m) => m.ProjectDocs), { loading });
const Labels = dynamic(() => import("./project-labels").then((m) => m.ProjectLabels), { loading });
const Settings = dynamic(() => import("./project-settings").then((m) => m.ProjectSettings), { loading });

export function LazyHoursPanel(props: ComponentProps<typeof HoursPanel>) {
  return <Hours {...props} />;
}
export function LazyMembersPanel(props: ComponentProps<typeof MembersPanel>) {
  return <Members {...props} />;
}
export function LazyMilestonesPanel(props: ComponentProps<typeof MilestonesPanel>) {
  return <Milestones {...props} />;
}
export function LazyProjectDocs(props: ComponentProps<typeof ProjectDocs>) {
  return <Docs {...props} />;
}
export function LazyProjectLabels(props: ComponentProps<typeof ProjectLabels>) {
  return <Labels {...props} />;
}
export function LazyProjectSettings(props: ComponentProps<typeof ProjectSettings>) {
  return <Settings {...props} />;
}
