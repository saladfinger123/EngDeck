import "server-only";
import { z } from "zod";
import { isAdmin } from "../../auth";
import { ApiError, forbidden } from "../../errors";
import {
  createCustomField,
  customFieldInput,
  customFieldsForProject,
  deleteCustomField,
  listAllCustomFields,
  setTaskCustomFields,
  updateCustomField,
  updateCustomFieldInput,
  type CustomFieldDef,
} from "../../services/custom-fields";
import { getTask } from "../../services/tasks";
import { defineTool, ref } from "../define";
import { projectId } from "../resolve";

const def = (f: CustomFieldDef) => ({
  id: f.id,
  key: f.key,
  name: f.name,
  type: f.type,
  options: f.options,
  required: f.required,
  projectId: f.projectId,
  scope: f.projectId == null ? "global" : "project",
  sortOrder: f.sortOrder,
});

export const customFieldTools = [
  defineTool({
    name: "list_custom_fields",
    title: "List custom fields",
    description:
      "Lists custom field definitions for a project (global + project-scoped). Pass all=true as admin to list every definition.",
    input: {
      project: ref.optional().describe("Project key or id"),
      all: z.boolean().default(false).describe("Admin: list every definition across projects"),
    },
    readOnly: true,
    run: async (actor, a) => {
      if (a.all) {
        if (!isAdmin(actor)) throw forbidden("Administrator role required");
        return (await listAllCustomFields()).map(def);
      }
      if (a.project === undefined) throw new ApiError("bad_request", "Provide `project` or set all=true");
      return (await customFieldsForProject(actor, await projectId(actor, a.project))).map(def);
    },
  }),

  defineTool({
    name: "create_custom_field",
    title: "Create custom field",
    description:
      "Creates a custom field (admin). Types: text, number, date, select, multi_select, user. Select types need options. Omit project for a global field. Returns the full definition list.",
    input: {
      name: z.string().min(1).max(120),
      key: z
        .string()
        .regex(/^[a-z][a-z0-9_]{0,59}$/)
        .optional()
        .describe("Stable key; auto-generated from name when omitted"),
      type: z.enum(["text", "number", "date", "select", "multi_select", "user"]),
      options: z.array(z.object({ value: z.string(), label: z.string(), color: z.string().optional() })).optional(),
      required: z.boolean().default(false),
      project: ref.optional().describe("Project key/id for project-scoped fields; omit for global"),
    },
    adminOnly: true,
    run: async (actor, a) => {
      const pid = a.project === undefined ? null : await projectId(actor, a.project);
      return (
        await createCustomField(
          actor,
          customFieldInput.parse({
            name: a.name,
            key: a.key,
            type: a.type,
            options: a.options,
            required: a.required,
            projectId: pid,
          }),
        )
      ).map(def);
    },
  }),

  defineTool({
    name: "update_custom_field",
    title: "Update custom field",
    description: "Updates a custom field's name, options or required flag (admin). Returns the full definition list.",
    input: {
      fieldId: z.number().int().positive(),
      name: z.string().min(1).max(120).optional(),
      options: z.array(z.object({ value: z.string(), label: z.string(), color: z.string().optional() })).nullish(),
      required: z.boolean().optional(),
    },
    adminOnly: true,
    run: async (actor, a) => {
      const { fieldId, ...rest } = a;
      return (await updateCustomField(actor, fieldId, updateCustomFieldInput.parse(rest))).map(def);
    },
  }),

  defineTool({
    name: "delete_custom_field",
    title: "Delete custom field",
    description: "Deletes a custom field definition and clears its values on tasks (admin). Returns the remaining definitions.",
    input: { fieldId: z.number().int().positive() },
    adminOnly: true,
    destructive: true,
    run: async (actor, a) => (await deleteCustomField(actor, a.fieldId)).map(def),
  }),

  defineTool({
    name: "get_task_custom_fields",
    title: "Get task custom field values",
    description: "Returns the custom field values stored on a task (keyed by field key).",
    input: { task: ref },
    readOnly: true,
    run: async (actor, a) => {
      const task = await getTask(actor, a.task);
      return { task: task.key, customFields: task.customFields };
    },
  }),

  defineTool({
    name: "set_task_custom_fields",
    title: "Set task custom fields",
    description: "Merges custom field values onto a task. Keys are field keys; pass null to clear a value. Returns the resulting map.",
    input: {
      task: ref,
      values: z.record(z.string(), z.unknown()).describe("Map of field key → value"),
    },
    run: async (actor, a) => {
      const customFields = await setTaskCustomFields(actor, a.task, a.values);
      return { task: String(a.task), customFields };
    },
  }),
];
