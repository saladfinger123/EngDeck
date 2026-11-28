import { z } from "zod";

/** Prefixes spreadsheet formula-trigger characters (`=`, `+`, `-`, `@`, `\t`, `\r`) with `'` to prevent formula injection. */
export function escapeExcelCell(value: unknown): string {
  if (value == null) return "";
  const text = String(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** Validates an ISO calendar date string (`YYYY-MM-DD`). */
export function validateImportDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const optionalDateStr = z
  .string()
  .trim()
  .refine(validateImportDate, "Expected YYYY-MM-DD")
  .nullable()
  .optional();

export const bulkUpdateTasksInput = z
  .object({
    taskIds: z.array(z.number().int().positive()).min(1).max(100),
    statusId: z.number().int().positive().optional(),
    assigneeId: z.number().int().positive().nullable().optional(),
    priorityId: z.number().int().positive().nullable().optional(),
    nextFollowUpDate: optionalDateStr,
    waitingOn: z.string().trim().max(200).nullable().optional(),
    parentId: z.number().int().positive().nullable().optional(),
  })
  .refine(
    (v) =>
      v.statusId !== undefined ||
      v.assigneeId !== undefined ||
      v.priorityId !== undefined ||
      v.nextFollowUpDate !== undefined ||
      v.waitingOn !== undefined ||
      v.parentId !== undefined,
    { message: "At least one update field must be provided" },
  );

export const MAX_TASK_DEPTH = 3;

export function exceedsTaskDepth(ancestorDepth: number, descendantHeight = 0, maxDepth = MAX_TASK_DEPTH): boolean {
  return ancestorDepth + 1 + descendantHeight > maxDepth;
}

export type BulkUpdateTasksInput = z.infer<typeof bulkUpdateTasksInput>;
