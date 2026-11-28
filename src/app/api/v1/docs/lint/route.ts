import { z } from "zod";
import { DOC_LINT_RULES, type DocLintRule } from "@/lib/doc-lint";
import { requireActor } from "@/server/auth";
import { ok, parseQuery, route } from "@/server/http";
import { lintProjectDocs } from "@/server/services/doc-lint";

const querySchema = z.object({
  project: z.string().trim().min(1),
  staleDraftDays: z.coerce.number().int().min(1).max(365).optional(),
  maxPinnedDocs: z.coerce.number().int().min(1).max(20).optional(),
  maxPinnedChars: z.coerce.number().int().min(200).max(50000).optional(),
  rules: z.string().optional(),
});

const VALID_RULES = new Set<string>(DOC_LINT_RULES);

export const GET = route(async (req) => {
  const actor = await requireActor();
  const q = parseQuery(req, querySchema);
  const rules = q.rules
    ? q.rules
        .split(",")
        .map((s) => s.trim())
        .filter((s): s is DocLintRule => VALID_RULES.has(s))
    : undefined;
  const projectRef = /^\d+$/.test(q.project) ? Number(q.project) : q.project;
  const result = await lintProjectDocs(actor, projectRef, {
    staleDraftDays: q.staleDraftDays,
    maxPinnedDocs: q.maxPinnedDocs,
    maxPinnedChars: q.maxPinnedChars,
    rules: rules?.length ? rules : undefined,
  });
  return ok(result);
});
