import "server-only";
import { z } from "zod";
import { createDepartment, departmentInput, listDepartments } from "../../services/departments";
import { createUser, createUserInput, listUsers, updateUser, updateUserInput, type UserDTO } from "../../services/users";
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
    description: "Lists departments with parent id, leader and active member count.",
    input: {},
    readOnly: true,
    run: async () => listDepartments(),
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
    name: "create_department",
    title: "Create department",
    description: "Creates a department, optionally under a parent department (admin only).",
    input: {
      name: z.string().min(1).max(120),
      description: z.string().optional(),
      parentId: z.number().int().optional(),
      leader: ref.optional().describe("Username or id of the department leader"),
    },
    adminOnly: true,
    run: async (actor, a) =>
      createDepartment(
        actor,
        departmentInput.parse({ name: a.name, description: a.description, parentId: a.parentId, leaderId: await userId(actor, a.leader) }),
      ),
  }),
];
