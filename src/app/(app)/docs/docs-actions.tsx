"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useUrlState } from "../tasks/use-url-state";
import { DocLintDialogButton } from "@/components/docs/doc-lint-dialog";
import { useDocs } from "./docs-shell";

export { DocLintDialogButton };

export function NewDocButton() {
  const t = useTranslations("docs");
  const { openCreate } = useDocs();
  return (
    <Button size="sm" onClick={() => openCreate()}>
      <Plus />
      {t("new")}
    </Button>
  );
}

export function DocsSearch({ initial }: { initial: string }) {
  const t = useTranslations("docs");
  const { update } = useUrlState();
  const [q, setQ] = useState(initial);
  return (
    <form
      role="search"
      className="relative w-full sm:w-72"
      onSubmit={(e) => {
        e.preventDefault();
        update({ q: q.trim() || null });
      }}
    >
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onBlur={() => q.trim() !== initial && update({ q: q.trim() || null })}
        placeholder={t("searchPlaceholder")}
        aria-label={t("searchPlaceholder")}
        className="h-8 pl-8"
      />
    </form>
  );
}
