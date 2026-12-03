import "server-only";
import { z } from "zod";
import { projectActivity } from "../../services/activity";
import { memberWorkload } from "../../services/project-views";
import {
  addMember,
  createProject,
  createProjectInput,
  getProject,
  listMembers,
  listProjects,
  memberInput,
  removeMember,
  setArchived,
  updateProject,
  updateProjectInput,
  type ProjectDTO,
} from "../../services/projects";
import { date, defineTool, ref } from "../define";
import { projectId, requireUserId } from "../resolve";

const summary = (p: ProjectDTO) => ({
  id: p.id,
  key: p.key,
  name: p.name,
  color: p.color,
  icon: p.icon,
  status: p.status,
  owner: p.owner ? `${p.owner.displayName} (@${p.owner.username})` : null,
  startDate: p.startDate,
  endDate: p.endDate,
  stats: p.stats,
});

const members = async (actor: Parameters<typeof listMembers>[0], id: number) =>
  (await listMembers(actor, id)).map((m) => ({ id: m.id, username: m.username, displayName: m.displayName, role: m.role }));

export const projectTools = [
  defineTool({
    name: "list_projects",
    title: "List projects",
    description: "Lists projects you can see with task stats (total, done, overdue, members).",
    input: {
      status: z.enum(["active", "archived", "all"]).default("active"),
      query: z.string().optional().describe("Filter by name or key"),
    },
    readOnly: true,
    run: async (actor, a) => (await listProjects(actor, { status: a.status, q: a.query, sort: "recent" })).map(summary),
  }),

  defineTool({
    name: "get_project",
    title: "Get project",
    description: "Returns a project's details, your role in it, and its members.",
    input: { project: ref.describe("Project key (e.g. PJ) or id") },
    readOnly: true,
    run: async (actor, a) => {
      const p = await getProject(actor, a.project);
      return { ...summary(p), description: p.description, myRole: p.myRole, canManage: p.canManage, members: await members(actor, p.id) };
    },
  }),

  defineTool({
    name: "create_project",
    title: "Create project",
    description: "Creates a project; you become its owner. The key (2-10 letters/digits, starting with a letter) prefixes task keys and cannot change.",
    input: {
      key: z.string().describe("e.g. WEB"),
      name: z.string().min(1).max(200),
      description: z.string().max(5000).optional(),
      color: z.string().max(16).optional().describe("Hex color like #2563eb"),
      icon: z.string().max(32).optional().describe("Curated Lucide icon key (e.g. briefcase, file-diff, wind, flame, factory, wrench, zap, gauge, hard-hat, package)"),
      startDate: date.optional(),
      endDate: date.optional(),
      members: z.array(ref).optional().describe("Usernames or ids added as members"),
    },
    run: async (actor, a) => {
      const memberIds = await Promise.all((a.members ?? []).map((m) => requireUserId(actor, m)));
      const p = await createProject(actor, createProjectInput.parse({ ...a, memberIds }));
      return { ...summary(p), members: await members(actor, p.id) };
    },
  }),

  defineTool({
    name: "update_project",
    title: "Update project",
    description: "Updates a project's name, description, dates, color or owner. Requires project owner/admin.",
    input: {
      project: ref,
      name: z.string().min(1).max(200).optional(),
      description: z.string().max(5000).nullable().optional(),
      color: z.string().max(16).nullable().optional(),
      icon: z.string().max(32).nullable().optional().describe("Curated Lucide icon key, or null to reset to key monogram"),
      startDate: date.nullable().optional(),
      endDate: date.nullable().optional(),
      owner: ref.optional().describe("Username or id of the new owner"),
    },
    run: async (actor, a) => {
      const id = await projectId(actor, a.project);
      const ownerId = a.owner === undefined ? undefined : await requireUserId(actor, a.owner);
      const { project: _p, owner: _o, ...rest } = a;
      void _p;
      void _o;
      return summary(await updateProject(actor, id, updateProjectInput.parse({ ...rest, ownerId })));
    },
  }),

  defineTool({
    name: "archive_project",
    title: "Archive or restore project",
    description: "Archives a project (read-only, hidden from default lists) or restores it with archived=false.",
    input: { project: ref, archived: z.boolean().default(true) },
    destructive: true,
    run: async (actor, a) => summary(await setArchived(actor, await projectId(actor, a.project), a.archived)),
  }),

  defineTool({
    name: "restore_project",
    title: "Restore archived project",
    description: "Restores an archived project back to active status. Requires project owner/admin and full API key scope.",
    input: { project: ref.describe("Project key (e.g. PJ) or id") },
    destructive: true,
    run: async (actor, a) => summary(await setArchived(actor, await projectId(actor, a.project), false)),
  }),

  defineTool({
    name: "add_project_member",
    title: "Add project member",
    description: "Adds a user to a project or changes their role (admin, member, viewer). Returns the member list.",
    input: { project: ref, user: ref.describe("Username or id"), role: z.enum(["admin", "member", "viewer"]).default("member") },
    destructive: true,
    run: async (actor, a) => {
      const id = await projectId(actor, a.project);
      await addMember(actor, id, memberInput.parse({ userId: await requireUserId(actor, a.user), role: a.role }));
      return members(actor, id);
    },
  }),

  defineTool({
    name: "remove_project_member",
    title: "Remove project member",
    description: "Removes a user from a project. The owner cannot be removed.",
    input: { project: ref, user: ref.describe("Username or id") },
    destructive: true,
    run: async (actor, a) => {
      const id = await projectId(actor, a.project);
      await removeMember(actor, id, await requireUserId(actor, a.user));
      return members(actor, id);
    },
  }),

  defineTool({
    name: "get_project_activity",
    title: "Get project activity",
    description: "Returns recent changes in a project (newest first), including which were made via agent.",
    input: { project: ref, limit: z.number().int().min(1).max(200).default(30) },
    readOnly: true,
    run: async (actor, a) =>
      (await projectActivity(actor, await projectId(actor, a.project), { limit: a.limit })).map((e) => ({
        at: e.createdAt,
        actor: e.actor?.username ?? null,
        entity: e.task?.key ?? `${e.entityType}#${e.entityId}`,
        action: e.action,
        changes: e.changes,
        viaAgent: e.viaAgent,
      })),
  }),

  defineTool({
    name: "get_project_workload",
    title: "Get project member workload",
    description: "Returns open, overdue, and done task counts plus 30-day logged hours per member for a project.",
    input: { project: ref.describe("Project key (e.g. PJ) or id") },
    readOnly: true,
    run: async (actor, a) => {
      const p = await getProject(actor, a.project);
      const [projectMembers, workload] = await Promise.all([listMembers(actor, p.id), memberWorkload(actor, p.id)]);
      const byId = new Map(projectMembers.map((m) => [m.id, m]));
      const rows: Array<{
        userId: number;
        username: string | null;
        displayName: string | null;
        role: string | null;
        open: number;
        overdue: number;
        done: number;
        hours30d: number;
      }> = projectMembers.map((m) => {
        const w = workload[m.id] ?? { open: 0, overdue: 0, done: 0, hours30d: 0 };
        return {
          userId: m.id,
          username: m.username,
          displayName: m.displayName,
          role: m.role,
          ...w,
        };
      });
      for (const [uidStr, w] of Object.entries(workload)) {
        const uid = Number(uidStr);
        if (!byId.has(uid)) {
          rows.push({
            userId: uid,
            username: null,
            displayName: null,
            role: null,
            ...w,
          });
        }
      }
      return { project: p.key, members: rows };
    },
  }),
];
