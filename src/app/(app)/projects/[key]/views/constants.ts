export const VIEWS = ["list", "board", "timeline", "calendar"] as const;
export type View = (typeof VIEWS)[number];

export const RANGES = ["week", "month", "last30", "all"] as const;
export type Range = (typeof RANGES)[number] | "custom";
