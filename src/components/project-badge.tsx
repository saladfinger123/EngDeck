"use client";

import { useTranslations } from "next-intl";
import {
  Briefcase,
  Building2,
  Check,
  ClipboardCheck,
  Compass,
  Cpu,
  Factory,
  FileDiff,
  Flame,
  FolderKanban,
  Gauge,
  Globe,
  HardHat,
  Layers,
  Milestone,
  Package,
  ShieldCheck,
  Truck,
  Wind,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { PROJECT_COLORS } from "@/lib/labels";
import {
  PROJECT_ICON_KEYS,
  normalizeProjectIcon,
  projectMonogram,
  type ProjectIconKey,
} from "@/lib/project-appearance";
import { cn } from "@/lib/utils";

const PROJECT_ICON_MAP: Record<ProjectIconKey, LucideIcon> = {
  briefcase: Briefcase,
  "file-diff": FileDiff,
  wind: Wind,
  flame: Flame,
  factory: Factory,
  wrench: Wrench,
  zap: Zap,
  gauge: Gauge,
  "hard-hat": HardHat,
  package: Package,
  truck: Truck,
  "building-2": Building2,
  compass: Compass,
  layers: Layers,
  "shield-check": ShieldCheck,
  cpu: Cpu,
  globe: Globe,
  "folder-kanban": FolderKanban,
  milestone: Milestone,
  "clipboard-check": ClipboardCheck,
};

type BadgeSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<BadgeSize, { box: string; icon: string; text: string }> = {
  xs: { box: "size-4 rounded-[4px]", icon: "size-2.5", text: "text-[8px]" },
  sm: { box: "size-5 rounded-[5px]", icon: "size-3", text: "text-[9px]" },
  md: { box: "size-7 rounded-md", icon: "size-3.5", text: "text-[10px]" },
  lg: { box: "size-10 rounded-lg", icon: "size-5", text: "text-xs" },
  xl: { box: "size-12 rounded-xl", icon: "size-6", text: "text-sm" },
};

export function ProjectBadge({
  project,
  size = "sm",
  className,
}: {
  project: { key: string; color?: string | null; icon?: string | null };
  size?: BadgeSize;
  className?: string;
}) {
  const accent = project.color || "var(--primary)";
  const iconKey = normalizeProjectIcon(project.icon);
  const Icon = iconKey ? PROJECT_ICON_MAP[iconKey] : null;
  const spec = SIZE_CLASSES[size];
  const isSolid = size === "lg" || size === "xl";
  const mono = projectMonogram(project.key, isSolid ? 3 : 2);

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-mono font-semibold tracking-tight select-none forced-colors:border forced-colors:border-[CanvasText]",
        spec.box,
        isSolid ? "text-white shadow-sm" : "border",
        className,
      )}
      style={
        isSolid
          ? { backgroundColor: accent }
          : {
              backgroundColor: `color-mix(in oklab, ${accent} 14%, transparent)`,
              borderColor: `color-mix(in oklab, ${accent} 34%, transparent)`,
              color: accent,
            }
      }
    >
      {Icon ? (
        <Icon className={spec.icon} />
      ) : (
        <span className={cn("leading-none", spec.text)}>{mono}</span>
      )}
    </span>
  );
}

export function ProjectAppearancePicker({
  value,
  projectKey,
  projectName,
  onChange,
  compact = false,
  disabled = false,
}: {
  value: { color: string; icon: ProjectIconKey | null };
  projectKey: string;
  projectName?: string;
  onChange: (next: { color: string; icon: ProjectIconKey | null }) => void;
  compact?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations("projects.appearance");
  const normalizedColor = value.color || PROJECT_COLORS[0];
  const mono = projectMonogram(projectKey || "PJ", 2);

  return (
    <div className={cn("space-y-3", disabled && "pointer-events-none opacity-60")}>
      {!compact && (
        <div className="flex items-center gap-2.5 rounded-lg border bg-muted/40 px-3 py-2">
          <ProjectBadge
            project={{ key: projectKey || "PJ", color: normalizedColor, icon: value.icon }}
            size="md"
          />
          <span className="truncate text-sm font-medium">
            {projectName || projectKey || "PJ"}
          </span>
        </div>
      )}

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">{t("color")}</p>
        <div className="flex flex-wrap gap-1.5">
          {PROJECT_COLORS.map((c) => {
            const active = normalizedColor.toLowerCase() === c.toLowerCase();
            return (
              <button
                key={c}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ color: c, icon: value.icon })}
                aria-label={c}
                aria-pressed={active}
                className={cn(
                  "flex size-6 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active && "ring-2 ring-ring",
                )}
                style={{ backgroundColor: c }}
              >
                {active && <Check className="size-3 text-white" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">{t("icon")}</p>
        <div className="grid grid-cols-7 gap-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange({ color: normalizedColor, icon: null })}
            aria-label={t("defaultMonogram")}
            title={t("defaultMonogram")}
            aria-pressed={!value.icon}
            className={cn(
              "flex h-7 items-center justify-center rounded-md border font-mono text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              !value.icon
                ? "border-primary/40 bg-sidebar-accent text-sidebar-accent-foreground"
                : "border-transparent bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {mono}
          </button>
          {PROJECT_ICON_KEYS.map((key) => {
            const Icon = PROJECT_ICON_MAP[key];
            const active = value.icon === key;
            const label = t(`icons.${key}`);
            return (
              <button
                key={key}
                type="button"
                disabled={disabled}
                onClick={() => onChange({ color: normalizedColor, icon: key })}
                aria-label={label}
                title={label}
                aria-pressed={active}
                className={cn(
                  "flex h-7 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary/40 bg-sidebar-accent text-foreground"
                    : "border-transparent bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
                style={
                  active
                    ? {
                        backgroundColor: `color-mix(in oklab, ${normalizedColor} 14%, transparent)`,
                        borderColor: `color-mix(in oklab, ${normalizedColor} 45%, transparent)`,
                        color: normalizedColor,
                      }
                    : undefined
                }
              >
                <Icon className="size-3.5" aria-hidden />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
