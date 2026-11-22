"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { FileText, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RelativeTime } from "@/components/date-label";
import { CreateDocDialog, type CreateDocDefaults } from "@/components/docs/create-doc-dialog";
import { indexTree } from "@/components/docs/tree";
import { EmptyState } from "@/components/empty-state";
import type { DocTreeNode } from "@/server/services/docs";

export function ProjectDocs({ projectId, nodes, canCreate }: { projectId: number; nodes: DocTreeNode[]; canCreate: boolean }) {
  const t = useTranslations("projects.docsTab");
  const td = useTranslations("docs");
  const [create, setCreate] = useState<{ open: boolean; defaults: CreateDocDefaults; nonce: number }>({
    open: false,
    defaults: { scope: "project", projectId },
    nonce: 0,
  });
  const { byParent, roots } = useMemo(() => indexTree(nodes), [nodes]);
  const top = roots.get(`project:${projectId}`) ?? [];
  const open = (parentId?: number) => setCreate((s) => ({ open: true, defaults: { scope: "project", projectId, parentId }, nonce: s.nonce + 1 }));

  const render = (list: DocTreeNode[], depth: number): React.ReactNode =>
    list.map((n) => (
      <li key={n.id}>
        <div className="group flex items-center gap-2 rounded-lg pr-2 hover:bg-muted/50" style={{ paddingLeft: 12 + depth * 20 }}>
          <Link href={`/docs/${n.id}`} className="flex min-w-0 flex-1 items-center gap-2.5 py-2 text-sm">
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{n.title}</span>
          </Link>
          <RelativeTime date={n.updatedAt} className="hidden text-xs text-muted-foreground sm:block" />
          {canCreate && (
            <Button variant="ghost" size="icon-xs" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => open(n.id)} aria-label={td("newSub")} title={td("newSub")}>
              <Plus />
            </Button>
          )}
        </div>
        {(byParent.get(n.id)?.length ?? 0) > 0 && <ul>{render(byParent.get(n.id)!, depth + 1)}</ul>}
      </li>
    ));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{td("pages", { count: nodes.length })}</p>
        {canCreate && (
          <Button size="sm" onClick={() => open()}>
            <Plus />
            {t("new")}
          </Button>
        )}
      </div>
      {top.length ? (
        <ul className="vx-stagger rounded-xl border bg-card p-1.5">{render(top, 0)}</ul>
      ) : (
        <EmptyState icon={FileText} description={t("empty")} />
      )}
      <CreateDocDialog key={create.nonce} open={create.open} defaults={create.defaults} onOpenChange={(o) => setCreate((s) => ({ ...s, open: o }))} />
    </div>
  );
}
