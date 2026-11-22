"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

export const LazyRichTextEditor = dynamic(
  () => import("./editor").then((m) => m.RichTextEditor),
  {
    ssr: false,
    loading: () => <Skeleton className="h-44 w-full rounded-lg" />,
  },
);
