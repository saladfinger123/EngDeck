import Link from "next/link";
import { Building2, FileText, Library } from "lucide-react";
import { RelativeTime } from "@/components/date-label";
import { UserAvatar } from "@/components/user-avatar";
import type { DocListItem } from "@/server/services/docs";

export function DocSpaceLabel({ doc, orgLabel }: { doc: Pick<DocListItem, "scope" | "project" | "department">; orgLabel: string }) {
  if (doc.scope === "project" && doc.project) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <span className="size-2 shrink-0 rounded-[3px]" style={{ backgroundColor: doc.project.color ?? "#6366f1" }} />
        <span className="truncate">{doc.project.name}</span>
      </span>
    );
  }
  if (doc.scope === "department" && doc.department) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <Building2 className="size-3 shrink-0" />
        <span className="truncate">{doc.department.name}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <Library className="size-3 shrink-0" />
      {orgLabel}
    </span>
  );
}

export function DocListRow({ doc, orgLabel }: { doc: DocListItem; orgLabel: string }) {
  return (
    <Link href={`/docs/${doc.id}`} className="flex gap-3 px-4 py-3 transition-colors hover:bg-muted/50">
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
        <FileText className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{doc.title}</span>
        {doc.excerpt && <span className="mt-0.5 line-clamp-1 block text-sm text-muted-foreground">{doc.excerpt}</span>}
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <DocSpaceLabel doc={doc} orgLabel={orgLabel} />
          {doc.updatedBy && (
            <span className="inline-flex items-center gap-1">
              <UserAvatar user={doc.updatedBy} size="xs" />
              {doc.updatedBy.displayName}
            </span>
          )}
          <RelativeTime date={doc.at} />
        </span>
      </span>
    </Link>
  );
}
