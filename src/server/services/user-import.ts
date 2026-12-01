import "server-only";
import { revalidateTag } from "next/cache";
import ExcelJS from "exceljs";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { hashPassword } from "@/lib/password";
import { isAdmin, type Actor } from "../auth";
import { ApiError, forbidden } from "../errors";
import { enqueueWebhookEvent } from "../webhooks/dispatch";
import { normalizeDepartmentPath, resolveDepartmentPathMap } from "@/lib/department-tree";
import { listDepartments } from "./departments";

const AVATAR_COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#f43f5e", "#8b5cf6", "#ec4899", "#14b8a6"];
const MAX_ROWS = 2000;

type Column = "username" | "displayName" | "password" | "email" | "phone" | "title" | "department" | "role";

const HEADERS: Record<Column, { en: string; zh: string; aliases: string[] }> = {
  username: { en: "Username", zh: "用户名", aliases: ["username", "user name", "login", "用户名", "账号", "登录名"] },
  displayName: { en: "Display name", zh: "姓名", aliases: ["display name", "displayname", "name", "full name", "姓名", "显示名", "名称"] },
  password: { en: "Password", zh: "初始密码", aliases: ["password", "initial password", "密码", "初始密码"] },
  email: { en: "Email", zh: "邮箱", aliases: ["email", "e-mail", "mail", "邮箱", "电子邮箱"] },
  phone: { en: "Phone", zh: "手机号", aliases: ["phone", "mobile", "手机", "手机号", "电话"] },
  title: { en: "Job title", zh: "职位", aliases: ["title", "job title", "position", "职位", "职务", "岗位"] },
  department: { en: "Department", zh: "部门", aliases: ["department", "dept", "部门"] },
  role: { en: "Role", zh: "角色", aliases: ["role", "角色"] },
};
const COLUMNS = Object.keys(HEADERS) as Column[];
const REQUIRED: Column[] = ["username", "displayName"];

const ROLE_VALUES: Record<string, "super_admin" | "employee"> = {
  super_admin: "super_admin",
  admin: "super_admin",
  "super admin": "super_admin",
  administrator: "super_admin",
  超级管理员: "super_admin",
  管理员: "super_admin",
  employee: "employee",
  member: "employee",
  user: "employee",
  员工: "employee",
  普通员工: "employee",
  成员: "employee",
};

export async function buildImportTemplate(locale: string) {
  const zh = locale.startsWith("zh");
  const wb = new ExcelJS.Workbook();
  wb.creator = "EngDeck";
  const ws = wb.addWorksheet(zh ? "用户" : "Users");
  ws.columns = COLUMNS.map((c) => ({
    header: (zh ? HEADERS[c].zh : HEADERS[c].en) + (REQUIRED.includes(c) ? " *" : ""),
    key: c,
    width: c === "email" ? 28 : c === "displayName" || c === "department" ? 18 : 16,
  }));
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE9A13B" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const departments = await listDepartments();
  const { flat } = resolveDepartmentPathMap(departments);
  const dept = flat[0]?.path ?? "";
  ws.addRow({
    username: "zhangsan",
    displayName: zh ? "张三" : "Zhang San",
    password: "",
    email: "zhangsan@example.com",
    phone: "13800000000",
    title: zh ? "前端工程师" : "Frontend engineer",
    department: dept,
    role: zh ? "员工" : "employee",
  });
  ws.addRow({
    username: "lisi",
    displayName: zh ? "李四" : "Li Si",
    password: "Welcome123",
    email: "",
    phone: "",
    title: zh ? "产品经理" : "Product manager",
    department: flat[1]?.path ?? dept,
    role: zh ? "员工" : "employee",
  });
  ws.getColumn("phone").numFmt = "@";
  const roleList = zh ? '"员工,超级管理员"' : '"employee,super_admin"';
  for (let r = 2; r <= 501; r++) {
    ws.getCell(`H${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [roleList] };
    if (departments.length) {
      ws.getCell(`G${r}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'${zh ? "部门" : "Departments"}'!$A$2:$A$${departments.length + 1}`],
      };
    }
  }

  const ds = wb.addWorksheet(zh ? "部门" : "Departments");
  ds.columns = [{ header: zh ? "部门名称" : "Department", key: "name", width: 28 }];
  ds.getRow(1).font = { bold: true };
  flat.forEach((d) => ds.addRow({ name: d.path }));

  const help = wb.addWorksheet(zh ? "说明" : "Instructions");
  help.getColumn(1).width = 100;
  const lines = zh
    ? [
        "填写说明",
        "· 带 * 的列为必填；用户名只能包含字母、数字、下划线、点和短横线，且不能与现有用户重复。",
        "· 初始密码留空时使用导入时填写的默认密码；密码至少 6 位。",
        "· 部门需与系统中已有部门名称或路径一致（见“部门”工作表；同名子部门请写“上级/下级”），可留空。",
        "· 角色可填“员工”或“超级管理员”，留空默认为员工。",
        "· 请保留第一行表头，示例行可直接覆盖或删除。单次最多导入 2000 行。",
      ]
    : [
        "How to fill in this template",
        "· Columns marked * are required. Usernames may contain letters, digits, _ . - and must be unique.",
        "· Leave Password empty to use the default password chosen when importing. Passwords need at least 6 characters.",
        "· Department must match an existing department name or path (see the Departments sheet; use Parent/Child for duplicate names); it may be empty.",
        "· Role is employee or super_admin; empty means employee.",
        "· Keep the header row; overwrite or delete the example rows. Up to 2000 rows per import.",
      ];
  lines.forEach((l, i) => {
    const row = help.addRow([l]);
    if (i === 0) row.font = { bold: true, size: 13 };
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export type ImportErrorCode =
  | "username_required"
  | "username_invalid"
  | "username_taken"
  | "username_duplicate"
  | "display_name_required"
  | "password_missing"
  | "password_short"
  | "password_too_long"
  | "email_invalid"
  | "department_unknown"
  | "department_ambiguous"
  | "role_unknown";

export type ImportRow = {
  row: number;
  username: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  department: string | null;
  role: "super_admin" | "employee";
  errors: ImportErrorCode[];
};

export const importOptions = z.object({
  dryRun: z.boolean().default(true),
  defaultPassword: z.string().max(128).optional(),
});

const norm = (s: string) => s.replace(/\*/g, "").trim().toLowerCase();

async function readRows(data: ArrayBuffer) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data);
  } catch {
    throw new ApiError("bad_request", "Could not read the file. Upload an .xlsx workbook.", { code: "invalid_file" });
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new ApiError("bad_request", "The workbook has no sheets", { code: "invalid_file" });
  const colIndex = new Map<Column, number>();
  ws.getRow(1).eachCell((cell, col) => {
    const text = norm(cell.text ?? "");
    const match = COLUMNS.find((c) => HEADERS[c].aliases.includes(text));
    if (match && !colIndex.has(match)) colIndex.set(match, col);
  });
  const missing = REQUIRED.filter((c) => !colIndex.has(c));
  if (missing.length) throw new ApiError("bad_request", `Missing columns: ${missing.join(", ")}`, { code: "missing_columns", columns: missing });

  const rows: { row: number; values: Record<Column, string> }[] = [];
  ws.eachRow({ includeEmpty: false }, (r, n) => {
    if (n === 1) return;
    const values = Object.fromEntries(COLUMNS.map((c) => [c, colIndex.has(c) ? (r.getCell(colIndex.get(c)!).text ?? "").trim() : ""])) as Record<
      Column,
      string
    >;
    if (Object.values(values).every((v) => !v)) return;
    rows.push({ row: n, values });
  });
  if (rows.length > MAX_ROWS) throw new ApiError("bad_request", `At most ${MAX_ROWS} rows per import`, { code: "too_many_rows" });
  return rows;
}

const USERNAME = /^[a-zA-Z0-9_.-]{2,64}$/;
const EMAIL = z.string().email().max(255);

export async function importUsers(actor: Actor, data: ArrayBuffer, opts: z.infer<typeof importOptions>) {
  if (!isAdmin(actor)) throw forbidden();
  const raw = await readRows(data);
  const [existing, departments] = await Promise.all([
    db.select({ username: sql<string>`lower(${schema.users.username})` }).from(schema.users),
    listDepartments(),
  ]);
  const taken = new Set(existing.map((u) => u.username));
  const { byPath, byName } = resolveDepartmentPathMap(departments);
  const seen = new Map<string, number>();
  const defaultPassword = opts.defaultPassword?.trim() || "";

  const rows: (ImportRow & { password: string; departmentId: number | null })[] = raw.map(({ row, values: v }) => {
    const errors: ImportErrorCode[] = [];
    const lower = v.username.toLowerCase();
    if (!v.username) errors.push("username_required");
    else if (!USERNAME.test(v.username)) errors.push("username_invalid");
    else if (taken.has(lower)) errors.push("username_taken");
    else if (seen.has(lower)) errors.push("username_duplicate");
    if (v.username) seen.set(lower, row);
    if (!v.displayName) errors.push("display_name_required");
    const password = v.password || defaultPassword;
    if (!password) errors.push("password_missing");
    else if (password.length < 6) errors.push("password_short");
    else if (password.length > 128) errors.push("password_too_long");
    if (v.email && !EMAIL.safeParse(v.email).success) errors.push("email_invalid");
    let departmentId: number | null = null;
    if (v.department) {
      const pathMatch = byPath.get(normalizeDepartmentPath(v.department));
      if (pathMatch != null) {
        departmentId = pathMatch;
      } else {
        const nameMatch = byName.get(v.department.toLowerCase());
        if (nameMatch === "ambiguous") errors.push("department_ambiguous");
        else if (nameMatch != null) departmentId = nameMatch;
        else errors.push("department_unknown");
      }
    }
    const roleKey = v.role.toLowerCase();
    const role = v.role ? (Object.hasOwn(ROLE_VALUES, roleKey) ? ROLE_VALUES[roleKey] : undefined) : "employee";
    if (!role) errors.push("role_unknown");
    return {
      row,
      username: v.username,
      displayName: v.displayName.slice(0, 120),
      email: v.email || null,
      phone: v.phone.slice(0, 32) || null,
      title: v.title.slice(0, 120) || null,
      department: v.department || null,
      role: role ?? "employee",
      errors,
      password,
      departmentId,
    };
  });

  const valid = rows.filter((r) => !r.errors.length);
  let created = 0;
  if (!opts.dryRun && valid.length) {
    const hashes: string[] = [];
    for (let i = 0; i < valid.length; i += 10) {
      const chunk = valid.slice(i, i + 10);
      const chunkHashes = await Promise.all(chunk.map((r) => hashPassword(r.password)));
      hashes.push(...chunkHashes);
      if (i + 10 < valid.length) {
        await new Promise<void>((r) => setImmediate(r));
      }
    }
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(schema.users)
        .values(
          valid.map((r, i) => ({
            username: r.username,
            displayName: r.displayName,
            passwordHash: hashes[i],
            email: r.email,
            phone: r.phone,
            title: r.title,
            role: r.role,
            departmentId: r.departmentId,
            avatarColor: AVATAR_COLORS[i % AVATAR_COLORS.length],
          })),
        )
        .returning({ id: schema.users.id });
      if (inserted.length) {
        await tx.insert(schema.changeLogs).values(
          inserted.map((u) => ({
            entityType: "user" as const,
            entityId: u.id,
            projectId: null,
            action: "imported",
            changes: [],
            actorId: actor.user.id,
            viaAgent: actor.viaApiKey,
          })),
        );
        await enqueueWebhookEvent(tx, {
          entityType: "user",
          entityId: inserted[0].id,
          projectId: null,
          action: "imported",
          changes: [],
          meta: { count: inserted.length, userIds: inserted.map((u) => u.id) },
          actor: { id: actor.user.id, username: actor.user.username, displayName: actor.user.displayName },
          viaAgent: actor.viaApiKey,
        });
      }
      created = inserted.length;
    });
    if (created > 0) {
      try {
        revalidateTag("users-picker", { expire: 0 });
      } catch {
        // No-op outside Next.js request context
      }
    }
  }
  return {
    dryRun: opts.dryRun,
    total: rows.length,
    valid: valid.length,
    invalid: rows.length - valid.length,
    created,
    rows: rows.map(({ password: _p, departmentId: _d, ...r }) => {
      void _p;
      void _d;
      return r;
    }),
  };
}

export type ImportResult = Awaited<ReturnType<typeof importUsers>>;
