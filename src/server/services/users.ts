import "server-only";
import { unstable_cache, revalidateTag } from "next/cache";
import { and, asc, count, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { NotificationPrefs } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/password";
import type { UserDeleteImpact } from "@/lib/user-delete";
import { isAdmin, type Actor } from "../auth";
import { ApiError, conflict, forbidden, notFound } from "../errors";
import { escapeLike, logChange } from "./common";
import { NOTIFICATION_TYPES } from "./notifications";

function invalidateUsersPicker() {
  try {
    revalidateTag("users-picker", { expire: 0 });
  } catch {
    // Ignore outside Next.js cache context (e.g. CLI scripts/tests).
  }
}

const AVATAR_COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#f43f5e", "#8b5cf6", "#ec4899", "#14b8a6"];

export const userColumns = {
  id: schema.users.id,
  username: schema.users.username,
  displayName: schema.users.displayName,
  email: schema.users.email,
  phone: schema.users.phone,
  title: schema.users.title,
  role: schema.users.role,
  departmentId: schema.users.departmentId,
  departmentName: schema.departments.name,
  locale: schema.users.locale,
  avatarColor: schema.users.avatarColor,
  isActive: schema.users.isActive,
  notificationPrefs: schema.users.notificationPrefs,
  lastLoginAt: schema.users.lastLoginAt,
  createdAt: schema.users.createdAt,
};

export type UserDTO = Awaited<ReturnType<typeof listUsers>>[number];

export const listUsersQuery = z.object({
  q: z.string().trim().optional(),
  departmentId: z.coerce.number().int().optional(),
  status: z.enum(["active", "inactive", "all"]).default("active"),
});

export async function listUsers(actor: Actor, query: z.infer<typeof listUsersQuery> = { status: "active" }) {
  const filters = [];
  const status = isAdmin(actor) ? query.status : "active";
  if (status === "active") filters.push(eq(schema.users.isActive, true));
  if (status === "inactive") filters.push(eq(schema.users.isActive, false));
  if (query.departmentId) filters.push(eq(schema.users.departmentId, query.departmentId));
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    filters.push(
      or(ilike(schema.users.username, like), ilike(schema.users.displayName, like), ilike(schema.users.email, like)),
    );
  }
  return db
    .select(userColumns)
    .from(schema.users)
    .leftJoin(schema.departments, eq(schema.departments.id, schema.users.departmentId))
    .where(and(...filters))
    .orderBy(asc(schema.users.id));
}

const loadUserPickerSummary = unstable_cache(
  async () =>
    db
      .select({
        id: schema.users.id,
        username: schema.users.username,
        displayName: schema.users.displayName,
        avatarColor: schema.users.avatarColor,
        departmentName: schema.departments.name,
      })
      .from(schema.users)
      .leftJoin(schema.departments, eq(schema.departments.id, schema.users.departmentId))
      .where(eq(schema.users.isActive, true))
      .orderBy(asc(schema.users.id)),
  ["users-picker"],
  { tags: ["users-picker"], revalidate: 120 },
);

export async function listUserPickerSummary() {
  return loadUserPickerSummary();
}

export async function getUser(id: number) {
  const [u] = await db
    .select(userColumns)
    .from(schema.users)
    .leftJoin(schema.departments, eq(schema.departments.id, schema.users.departmentId))
    .where(eq(schema.users.id, id));
  if (!u) throw notFound("User");
  return u;
}

const username = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(/^[a-zA-Z0-9_.-]+$/, "Only letters, digits, _ . - are allowed");
const password = z.string().min(6).max(128);

export const createUserInput = z.object({
  username,
  displayName: z.string().trim().min(1).max(120),
  password,
  email: z.string().trim().email().max(255).nullish().or(z.literal("")),
  title: z.string().trim().max(120).nullish(),
  phone: z.string().trim().max(32).nullish(),
  role: z.enum(["super_admin", "employee"]).default("employee"),
  departmentId: z.number().int().nullish(),
});

export async function createUser(actor: Actor, input: z.infer<typeof createUserInput>) {
  if (!isAdmin(actor)) throw forbidden();
  const [exists] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(sql`lower(${schema.users.username}) = lower(${input.username})`);
  if (exists) throw conflict("Username already taken");
  const [row] = await db
    .insert(schema.users)
    .values({
      username: input.username,
      displayName: input.displayName,
      passwordHash: await hashPassword(input.password),
      email: input.email || null,
      title: input.title || null,
      phone: input.phone || null,
      role: input.role,
      departmentId: input.departmentId ?? null,
      avatarColor: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
    })
    .returning({ id: schema.users.id });
  await logChange(db, actor, { entityType: "user", entityId: row.id, action: "created" });
  invalidateUsersPicker();
  return getUser(row.id);
}

export const updateUserInput = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().email().max(255).nullish().or(z.literal("")),
  title: z.string().trim().max(120).nullish(),
  phone: z.string().trim().max(32).nullish(),
  role: z.enum(["super_admin", "employee"]).optional(),
  departmentId: z.number().int().nullish(),
  isActive: z.boolean().optional(),
});

export async function updateUser(actor: Actor, id: number, input: z.infer<typeof updateUserInput>) {
  if (!isAdmin(actor)) throw forbidden();
  const before = await getUser(id);
  if (id === actor.user.id && (input.isActive === false || input.role === "employee")) {
    throw new ApiError("bad_request", "You cannot deactivate or demote yourself");
  }
  const patch = {
    ...input,
    ...(input.email !== undefined && { email: input.email || null }),
  };
  await db.update(schema.users).set(patch).where(eq(schema.users.id, id));
  if (input.isActive === false) await db.delete(schema.sessions).where(eq(schema.sessions.userId, id));
  const changes = Object.entries(patch)
    .filter(([k, v]) => v !== undefined && (before as Record<string, unknown>)[k] !== v)
    .map(([field, to]) => ({ field, from: (before as Record<string, unknown>)[field] ?? null, to }));
  if (changes.length) await logChange(db, actor, { entityType: "user", entityId: id, action: "updated", changes });
  invalidateUsersPicker();
  return getUser(id);
}

export async function getUserDeleteImpact(actor: Actor, id: number): Promise<UserDeleteImpact> {
  if (!isAdmin(actor)) throw forbidden();
  await getUser(id);
  const [[taskRow], [docRow], [workLogRow], [weeklyReportRow], [deptRow]] = await Promise.all([
    db
      .select({ value: count() })
      .from(schema.tasks)
      .where(
        and(
          isNull(schema.tasks.deletedAt),
          or(eq(schema.tasks.assigneeId, id), eq(schema.tasks.reviewerId, id), eq(schema.tasks.creatorId, id)),
        ),
      ),
    db
      .select({ value: count() })
      .from(schema.docs)
      .where(and(isNull(schema.docs.deletedAt), or(eq(schema.docs.authorId, id), eq(schema.docs.updatedById, id)))),
    db.select({ value: count() }).from(schema.workLogs).where(eq(schema.workLogs.userId, id)),
    db.select({ value: count() }).from(schema.weeklyReports).where(eq(schema.weeklyReports.userId, id)),
    db.select({ value: count() }).from(schema.departments).where(eq(schema.departments.leaderId, id)),
  ]);
  return {
    tasks: Number(taskRow?.value ?? 0),
    docs: Number(docRow?.value ?? 0),
    workLogs: Number(workLogRow?.value ?? 0),
    weeklyReports: Number(weeklyReportRow?.value ?? 0),
    ledDepartments: Number(deptRow?.value ?? 0),
  };
}

export async function deleteUser(actor: Actor, id: number) {
  if (!isAdmin(actor)) throw forbidden();
  if (id === actor.user.id) {
    throw new ApiError("bad_request", "You cannot delete your own account", { code: "cannot_delete_self" });
  }
  const user = await getUser(id);
  if (user.isActive) {
    throw new ApiError("conflict", "Deactivate the user before deleting", { code: "user_must_be_inactive" });
  }
  await db.transaction(async (tx) => {
    // departments.leader_id has no foreign key constraint on users.id.
    await tx.update(schema.departments).set({ leaderId: null }).where(eq(schema.departments.leaderId, id));
    await tx.delete(schema.users).where(eq(schema.users.id, id));
    await logChange(tx, actor, {
      entityType: "user",
      entityId: id,
      action: "deleted",
      meta: { username: user.username, displayName: user.displayName },
    });
  });
  invalidateUsersPicker();
  return { id, username: user.username };
}

export async function resetPassword(actor: Actor, id: number, newPassword: string) {
  if (!isAdmin(actor)) throw forbidden();
  password.parse(newPassword);
  await getUser(id);
  const passwordHash = await hashPassword(newPassword);
  await db.transaction(async (tx) => {
    await tx.update(schema.users).set({ passwordHash }).where(eq(schema.users.id, id));
    await tx.delete(schema.sessions).where(eq(schema.sessions.userId, id));
    await tx
      .update(schema.apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.apiKeys.userId, id), isNull(schema.apiKeys.revokedAt)));
    await logChange(tx, actor, { entityType: "user", entityId: id, action: "password_reset" });
  });
}

export const notificationPrefsInput = z.object({
  disabledTypes: z.array(z.enum(NOTIFICATION_TYPES)).max(NOTIFICATION_TYPES.length).optional(),
});

export const updateMeInput = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().email().max(255).nullish().or(z.literal("")),
  title: z.string().trim().max(120).nullish(),
  phone: z.string().trim().max(32).nullish(),
  locale: z.enum(["zh-CN", "en"]).optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
  notificationPrefs: notificationPrefsInput.optional(),
});

export async function updateMe(actor: Actor, input: z.infer<typeof updateMeInput>) {
  if (actor.viaApiKey) throw forbidden("Account profile cannot be modified with an API key");
  const { notificationPrefs, ...rest } = input;
  const normalizedPrefs: NotificationPrefs | undefined =
    notificationPrefs === undefined
      ? undefined
      : {
          ...(notificationPrefs.disabledTypes !== undefined
            ? { disabledTypes: [...new Set(notificationPrefs.disabledTypes)] }
            : {}),
        };
  await db
    .update(schema.users)
    .set({
      ...rest,
      ...(rest.email !== undefined && { email: rest.email || null }),
      ...(normalizedPrefs !== undefined && { notificationPrefs: normalizedPrefs }),
    })
    .where(eq(schema.users.id, actor.user.id));
  invalidateUsersPicker();
  return getUser(actor.user.id);
}

export const changePasswordInput = z.object({ currentPassword: z.string().min(1), newPassword: password });

export async function changePassword(actor: Actor, input: z.infer<typeof changePasswordInput>) {
  if (actor.viaApiKey) throw forbidden("Password cannot be changed with an API key");
  if (!(await verifyPassword(input.currentPassword, actor.user.passwordHash))) {
    throw new ApiError("bad_request", "Current password is incorrect", { field: "currentPassword" });
  }
  await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(input.newPassword) })
    .where(eq(schema.users.id, actor.user.id));
  await db.delete(schema.sessions).where(eq(schema.sessions.userId, actor.user.id));
}

export async function authenticate(usernameInput: string, passwordInput: string) {
  const [user] = await db
    .select()
    .from(schema.users)
    .where(sql`lower(${schema.users.username}) = lower(${usernameInput.trim()})`);
  if (!user || !(await verifyPassword(passwordInput, user.passwordHash))) {
    throw new ApiError("unauthorized", "Invalid username or password");
  }
  if (!user.isActive) throw new ApiError("forbidden", "This account has been deactivated");
  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, user.id));
  return user;
}

export async function countActiveAdmins() {
  const [{ value }] = await db
    .select({ value: count() })
    .from(schema.users)
    .where(and(eq(schema.users.role, "super_admin"), eq(schema.users.isActive, true)));
  return value;
}
