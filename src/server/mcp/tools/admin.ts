import "server-only";
import { z } from "zod";
import { DISCIPLINE_CODE_RE } from "@/lib/doc-engineering";
import {
  createDepartment,
  deleteDepartment,
  departmentInput,
  listDepartments,
  updateDepartment,
} from "../../services/departments";
import { listDisciplines } from "../../services/disciplines";
import { ApiError } from "../../errors";
import { createUser, createUserInput, deleteUser, listUsers, updateUser, updateUserInput, type UserDTO } from "../../services/users";
import { defineTool, ref } from "../define";
import { userId } from "../resolve";

const user = (u: UserDTO) => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  title: u.title,
  email: u.email,
  role: u.role,
  department: u.departmentName,
  isActive: u.isActive,
});

export const userTools = [
  defineTool({
    name: "list_users",
    title: "List users",
    description: "Lists users (id, username, display name, department). Use usernames to assign tasks. Only admins can include deactivated users.",
    input: {
      query: z.string().optional().describe("Matches username, name or email"),
      departmentId: z.number().int().optional(),
      status: z.enum(["active", "inactive", "all"]).default("active"),
    },
    readOnly: true,
    run: async (actor, a) => (await listUsers(actor, { q: a.query, departmentId: a.departmentId, status: a.status })).map(user),
  }),

  defineTool({
    name: "list_departments",
    title: "List departments",
    description: "Lists departments with discipline code, doc space flag, parent id, leader, active member count, and doc count.",
    input: {},
    readOnly: true,
    run: async () => listDepartments(),
  }),

  defineTool({
    name: "list_disciplines",
    title: "List engineering disciplines",
    description: "Lists configured engineering discipline codes and localized names. Use these codes for document `discipline` and department `code`.",
    input: {
      includeInactive: z.boolean().default(false).describe("Include deactivated discipline codes"),
    },
    readOnly: true,
    run: async (_actor, a) => listDisciplines({ includeInactive: a.includeInactive }),
  }),

  defineTool({
    name: "create_user",
    title: "Create user",
    description: "Creates a user account (admin only). Role is employee unless super_admin is given.",
    input: {
      username: z.string().describe("Letters, digits, _ . -"),
      displayName: z.string(),
      password: z.string().min(6),
      email: z.string().optional(),
      title: z.string().optional(),
      phone: z.string().optional(),
      departmentId: z.number().int().optional(),
      role: z.enum(["super_admin", "employee"]).default("employee"),
    },
    adminOnly: true,
    run: async (actor, a) => user(await createUser(actor, createUserInput.parse(a))),
  }),

  defineTool({
    name: "update_user",
    title: "Update or deactivate user",
    description: "Updates a user's profile, role or department, or deactivates/reactivates them with isActive (admin only). Deactivation signs the user out.",
    input: {
      user: ref.describe("Username or id"),
      displayName: z.string().optional(),
      title: z.string().nullable().optional(),
      email: z.string().nullable().optional(),
      departmentId: z.number().int().nullable().optional(),
      role: z.enum(["super_admin", "employee"]).optional(),
      isActive: z.boolean().optional(),
    },
    adminOnly: true,
    run: async (actor, a) => {
      const { user: ref, ...rest } = a;
      return user(await updateUser(actor, (await userId(actor, ref))!, updateUserInput.parse(rest)));
    },
  }),

  defineTool({
    name: "delete_user",
    title: "Delete deactivated user",
    description:
      "Permanently deletes a deactivated user account and releases their username (super_admin only). Permanently cascades their work logs and weekly reports; tasks, docs, and led departments stay intact with unassigned user links.",
    input: {
      user: ref.describe("Username or id of a deactivated user"),
    },
    adminOnly: true,
    destructive: true,
    run: async (actor, a) => {
      const id = await userId(actor, a.user);
      if (typeof id !== "number" || id <= 0) {
        throw new ApiError("bad_request", "Valid user id or username is required");
      }
      const deleted = await deleteUser(actor, id);
      return { deleted: true, ...deleted };
    },
  }),

  defineTool({
    name: "create_department",
    title: "Create department",
    description: "Creates a department, optionally bound to a discipline code and/or under a parent department (admin only).",
    input: {
      name: z.string().min(1).max(120),
      code: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).optional().describe("Discipline code from list_disciplines"),
      hasDocSpace: z.boolean().optional().describe("Expose department space in Knowledge Base (defaults true when code is set)"),
      description: z.string().optional(),
      parentId: z.number().int().optional(),
      leader: ref.optional().describe("Username or id of the department leader"),
      sortOrder: z.number().int().optional(),
    },
    adminOnly: true,
    run: async (actor, a) =>
      createDepartment(
        actor,
        departmentInput.parse({
          name: a.name,
          code: a.code,
          hasDocSpace: a.hasDocSpace,
          description: a.description,
          parentId: a.parentId,
          leaderId: await userId(actor, a.leader),
          sortOrder: a.sortOrder,
        }),
      ),
  }),

  defineTool({
    name: "update_department",
    title: "Update department",
    description: "Updates a department's name, discipline code, doc space visibility, parent, leader or sortOrder (admin only).",
    input: {
      id: z.number().int().positive(),
      name: z.string().min(1).max(120).optional(),
      code: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullable().optional().describe("Discipline code or null to unlink"),
      hasDocSpace: z.boolean().optional(),
      description: z.string().nullable().optional(),
      parentId: z.number().int().nullable().optional(),
      leader: ref.nullable().optional().describe("Username, id, or null/'none' to clear"),
      sortOrder: z.number().int().optional(),
    },
    adminOnly: true,
    run: async (actor, a) => {
      const patch: Record<string, unknown> = {};
      if (a.name !== undefined) patch.name = a.name;
      if (a.code !== undefined) patch.code = a.code;
      if (a.hasDocSpace !== undefined) patch.hasDocSpace = a.hasDocSpace;
      if (a.description !== undefined) patch.description = a.description;
      if (a.parentId !== undefined) patch.parentId = a.parentId;
      if (a.leader !== undefined) patch.leaderId = await userId(actor, a.leader);
      if (a.sortOrder !== undefined) patch.sortOrder = a.sortOrder;
      return updateDepartment(actor, a.id, departmentInput.partial().parse(patch));
    },
  }),

  defineTool({
    name: "delete_department",
    title: "Delete department",
    description: "Deletes an empty department (blocked if it has sub-departments or any knowledge base documents; admin only).",
    input: {
      id: z.number().int().positive(),
    },
    adminOnly: true,
    destructive: true,
    run: async (actor, a) => {
      await deleteDepartment(actor, a.id);
      return { ok: true };
    },
  }),
];
