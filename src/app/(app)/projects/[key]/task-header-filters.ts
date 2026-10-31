import type { CustomFieldDef } from "@/server/services/custom-fields";
import type { TaskDTO } from "@/server/services/tasks";

export type HeaderFilters = Record<string, string[]>;
export type HeaderOption = { value: string; label: string; count: number };
export type HeaderFacets = Record<string, HeaderOption[]>;

const standardIds = new Set(["key", "title", "status", "priority", "assignee", "reviewer", "type", "milestone", "start", "due", "followUp", "waitingSince", "created", "updated", "parent"]);
const emptyValue = "n:";

function day(value: string | Date | null) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function rawValues(task: TaskDTO, id: string, fields: CustomFieldDef[]): unknown[] {
  switch (id) {
    case "key": return [task.key];
    case "title": return [task.title];
    case "status": return [task.status.id];
    case "priority": return [task.priority?.id];
    case "assignee": return [task.assignee?.id];
    case "reviewer": return [task.reviewer?.id];
    case "type": return [task.type?.id];
    case "milestone": return [task.milestone?.id];
    case "start": return [day(task.startDate)];
    case "due": return [day(task.dueDate)];
    case "followUp": return [day(task.status.category === "done" || task.status.category === "cancelled" ? null : task.nextFollowUpDate)];
    case "waitingSince": return [day(task.waitingSince)];
    case "created": return [day(task.createdAt)];
    case "updated": return [day(task.updatedAt)];
    case "parent": return [task.parent?.key];
    default: {
      const field = fields.find((item) => "custom:" + item.id === id);
      const value = field ? task.customFields?.[field.key] : null;
      return Array.isArray(value) ? value : [value];
    }
  }
}

export function headerValues(task: TaskDTO, id: string, fields: CustomFieldDef[]) {
  const values = rawValues(task, id, fields)
    .filter((value) => value !== null && value !== undefined && value !== "")
    .map((value) => "v:" + String(value));
  return [...new Set(values.length ? values : [emptyValue])];
}

function valueLabel(task: TaskDTO, id: string, value: string, fields: CustomFieldDef[]) {
  if (value === emptyValue) return "";
  switch (id) {
    case "status": return task.status.name;
    case "priority": return task.priority?.name ?? "";
    case "assignee": return task.assignee?.displayName ?? "";
    case "reviewer": return task.reviewer?.displayName ?? "";
    case "type": return task.type?.name ?? "";
    case "milestone": return task.milestone?.name ?? "";
    case "parent": return task.parent ? task.parent.key + " · " + task.parent.title : "";
    default: {
      const field = fields.find((item) => "custom:" + item.id === id);
      return field?.options?.find((item) => item.value === value.slice(2))?.label ?? value.slice(2);
    }
  }
}

export function parseHeaderFilters(raw: string | undefined, fields: CustomFieldDef[]): HeaderFilters {
  if (!raw || raw.length > 8000) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const allowed = new Set([...standardIds, ...fields.map((field) => "custom:" + field.id)]);
    const result: HeaderFilters = {};
    for (const [id, values] of Object.entries(parsed)) {
      if (!allowed.has(id) || !Array.isArray(values) || values.length > 100) continue;
      const valid = [...new Set(values.filter((value): value is string =>
        typeof value === "string" && value.length <= 550 && (value === emptyValue || value.startsWith("v:"))))];
      if (valid.length) result[id] = valid;
    }
    return result;
  } catch {
    return {};
  }
}

export function matchesHeaders(task: TaskDTO, filters: HeaderFilters, fields: CustomFieldDef[], except?: string) {
  return Object.entries(filters).every(([id, selected]) =>
    id === except || selected.length === 0 || headerValues(task, id, fields).some((value) => selected.includes(value)));
}

export function buildHeaderFacets(tasks: TaskDTO[], filters: HeaderFilters, fields: CustomFieldDef[]): HeaderFacets {
  const ids = [...standardIds, ...fields.map((field) => "custom:" + field.id)];
  return Object.fromEntries(ids.map((id) => {
    const options = new Map<string, HeaderOption>();
    for (const task of tasks) {
      if (!matchesHeaders(task, filters, fields, id)) continue;
      for (const value of headerValues(task, id, fields)) {
        const option = options.get(value);
        if (option) option.count++;
        else options.set(value, { value, label: valueLabel(task, id, value, fields), count: 1 });
      }
    }
    for (const value of filters[id] ?? []) {
      if (!options.has(value)) options.set(value, { value, label: value === emptyValue ? "" : value.slice(2), count: 0 });
    }
    return [id, [...options.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))];
  }));
}
