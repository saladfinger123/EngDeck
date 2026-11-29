import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { hashPassword } from "@/lib/password";
import type { Tx } from "./index";
import { DEFAULT_DISCIPLINE_DEFS } from "@/lib/doc-engineering";
import * as s from "./schema";
import { seedKnowledgeDemo } from "./seed-knowledge";

export type SeedContext = {
  adminId: number;
  statuses: Record<string, number>;
  types: Record<string, number>;
  priorities: Record<string, number>;
};

export async function seedDefaults(tx: Tx): Promise<SeedContext> {
  const statusRows = await tx
    .insert(s.taskStatuses)
    .values([
      { key: "todo", name: "待处理", category: "todo", color: "#94a3b8", sortOrder: 1, isSystem: true },
      { key: "in_progress", name: "进行中", category: "in_progress", color: "#3b82f6", sortOrder: 2, isSystem: true },
      { key: "in_review", name: "待确认", category: "review", color: "#f59e0b", sortOrder: 3, isSystem: true },
      { key: "done", name: "已完成", category: "done", color: "#10b981", sortOrder: 4, isSystem: true },
      { key: "cancelled", name: "已取消", category: "cancelled", color: "#a1a1aa", sortOrder: 5, isSystem: true },
    ])
    .returning();
  const typeRows = await tx
    .insert(s.taskTypes)
    .values([
      { key: "coordination", name: "协调事项", color: "#6366f1", icon: "check-square", sortOrder: 1, isSystem: true },
      { key: "technical_issue", name: "技术问题", color: "#0ea5e9", icon: "trending-up", sortOrder: 2, isSystem: true },
      { key: "site_issue", name: "现场问题", color: "#ef4444", icon: "bug", sortOrder: 3, isSystem: true },
      { key: "procurement_vendor", name: "采购/供应商事项", color: "#f59e0b", icon: "package", sortOrder: 4, isSystem: true },
      { key: "decision", name: "待决策", color: "#8b5cf6", icon: "sparkles", sortOrder: 5, isSystem: true },
      { key: "meeting_action", name: "会议行动项", color: "#14b8a6", icon: "check-square", sortOrder: 6, isSystem: true },
      { key: "other", name: "其他", color: "#64748b", icon: "check-square", sortOrder: 7, isSystem: true },
    ])
    .returning();
  const priorityRows = await tx
    .insert(s.taskPriorities)
    .values([
      { key: "urgent", name: "紧急", color: "#ef4444", level: 4, isSystem: true },
      { key: "high", name: "高", color: "#f97316", level: 3, isSystem: true },
      { key: "medium", name: "中", color: "#eab308", level: 2, isSystem: true },
      { key: "low", name: "低", color: "#94a3b8", level: 1, isSystem: true },
    ])
    .returning();

  await tx
    .insert(s.disciplines)
    .values(
      DEFAULT_DISCIPLINE_DEFS.map((d) => ({
        code: d.code,
        name: d.name,
        nameEn: d.nameEn,
        description: d.description,
        sortOrder: d.sortOrder,
        isSystem: true,
        isActive: true,
      })),
    )
    .onConflictDoNothing();

  await tx.insert(s.customFieldDefs).values({
    key: "occurrence_stage",
    name: "发生环节",
    type: "select",
    sortOrder: 1,
    options: [
      { value: "design", label: "设计" },
      { value: "procurement", label: "采购" },
      { value: "construction", label: "施工" },
      { value: "commissioning", label: "调试" },
      { value: "other", label: "其他" },
    ],
  });

  const envAdminPassword = process.env.ADMIN_PASSWORD?.trim();
  const adminPassword = envAdminPassword || randomBytes(12).toString("base64url");
  if (!envAdminPassword) {
    console.log(`[seed] Generated one-time admin password for "admin": ${adminPassword}`);
  }

  const [admin] = await tx
    .insert(s.users)
    .values({
      username: "admin",
      displayName: "管理员",
      email: "admin@example.com",
      passwordHash: await hashPassword(adminPassword),
      role: "super_admin",
      avatarColor: "#6366f1",
      title: "系统管理员",
    })
    .returning();

  const byKey = <T extends { key: string; id: number }>(rows: T[]) =>
    Object.fromEntries(rows.map((r) => [r.key, r.id])) as Record<string, number>;

  return {
    adminId: admin.id,
    statuses: byKey(statusRows),
    types: byKey(typeRows),
    priorities: byKey(priorityRows),
  };
}

function day(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

function hoursAgo(h: number) {
  return new Date(Date.now() - h * 3600_000);
}

export async function seedDemo(tx: Tx, ctx: SeedContext) {
  const [rd, pm, design, mkt] = await tx
    .insert(s.departments)
    .values([
      { name: "研发部", description: "负责产品研发与技术架构", sortOrder: 1 },
      { name: "产品部", description: "产品规划与需求管理", sortOrder: 2 },
      { name: "设计部", description: "交互与视觉设计", sortOrder: 3 },
      { name: "市场部", description: "品牌、增长与运营", sortOrder: 4 },
    ])
    .returning();
  await tx.insert(s.departments).values([
    { name: "前端组", parentId: rd.id, sortOrder: 1 },
    { name: "后端组", parentId: rd.id, sortOrder: 2 },
  ]);

  const envDemoPassword = process.env.DEMO_PASSWORD?.trim();
  const demoPassword = envDemoPassword || randomBytes(12).toString("base64url");
  if (!envDemoPassword) {
    console.log(`[seed] Generated one-time demo password for demo accounts: ${demoPassword}`);
  }
  const demoHash = await hashPassword(demoPassword);
  const people = await tx
    .insert(s.users)
    .values([
      { username: "zhangwei", displayName: "张伟", title: "技术负责人", departmentId: rd.id, avatarColor: "#0ea5e9" },
      { username: "lina", displayName: "李娜", title: "产品经理", departmentId: pm.id, avatarColor: "#f43f5e" },
      { username: "wangfang", displayName: "王芳", title: "前端工程师", departmentId: rd.id, avatarColor: "#10b981" },
      { username: "chenjie", displayName: "陈杰", title: "后端工程师", departmentId: rd.id, avatarColor: "#f59e0b" },
      { username: "liuyang", displayName: "刘洋", title: "UI 设计师", departmentId: design.id, avatarColor: "#8b5cf6" },
      { username: "zhaomin", displayName: "赵敏", title: "市场专员", departmentId: mkt.id, avatarColor: "#ec4899" },
    ].map((u) => ({ ...u, email: `${u.username}@example.com`, passwordHash: demoHash })))
    .returning();
  const [zhangwei, lina, wangfang, chenjie, liuyang, zhaomin] = people.map((p) => p.id);
  const admin = ctx.adminId;

  await tx.update(s.departments).set({ leaderId: zhangwei }).where(eq(s.departments.id, rd.id));

  const projectDefs = [
    {
      key: "PJ",
      name: "EngDeck 平台 2.0",
      description: "新一代项目协作平台：任务、知识库与 Agent 集成。",
      color: "#6366f1",
      ownerId: zhangwei,
      departmentId: rd.id,
      startDate: day(-45),
      endDate: day(60),
      members: [admin, zhangwei, lina, wangfang, chenjie, liuyang],
    },
    {
      key: "WEB",
      name: "官网改版",
      description: "品牌官网全新改版，提升转化率与加载速度。",
      color: "#10b981",
      ownerId: lina,
      departmentId: pm.id,
      startDate: day(-20),
      endDate: day(25),
      members: [admin, lina, wangfang, liuyang, zhaomin],
    },
    {
      key: "MOB",
      name: "移动端 App",
      description: "iOS / Android 客户端，首期覆盖任务查看与评论。",
      color: "#f59e0b",
      ownerId: chenjie,
      departmentId: rd.id,
      startDate: day(-10),
      endDate: day(90),
      members: [admin, zhangwei, chenjie, wangfang, lina],
    },
    {
      key: "OPS",
      name: "2025 年度运维迁移",
      description: "已完成的机房迁移项目，归档备查。",
      color: "#64748b",
      ownerId: zhangwei,
      departmentId: rd.id,
      startDate: day(-200),
      endDate: day(-60),
      members: [admin, zhangwei, chenjie],
      archived: true,
    },
  ];

  const projectIds: Record<string, number> = {};
  for (const p of projectDefs) {
    const { members, archived, ...values } = p;
    const [row] = await tx
      .insert(s.projects)
      .values({
        ...values,
        createdById: values.ownerId,
        status: archived ? "archived" : "active",
        archivedAt: archived ? hoursAgo(24 * 50) : null,
      })
      .returning();
    projectIds[p.key] = row.id;
    await tx.insert(s.projectMembers).values(
      members.map((userId) => ({
        projectId: row.id,
        userId,
        role: userId === values.ownerId ? ("owner" as const) : ("member" as const),
      })),
    );
    await tx.insert(s.changeLogs).values({
      entityType: "project",
      entityId: row.id,
      projectId: row.id,
      actorId: values.ownerId,
      action: "created",
      createdAt: hoursAgo(24 * 30),
    });
  }

  const [m1, m2, m3] = await tx
    .insert(s.milestones)
    .values([
      { projectId: projectIds.PJ, name: "Alpha 内测", description: "核心任务流程可用，内部团队试用。", startDate: day(-30), dueDate: day(10), sortOrder: 1 },
      { projectId: projectIds.PJ, name: "Beta 公测", description: "知识库、Webhook 与 MCP 集成对外开放。", startDate: day(11), dueDate: day(45), sortOrder: 2 },
      { projectId: projectIds.WEB, name: "首页上线", startDate: day(-14), dueDate: day(14), sortOrder: 1 },
    ])
    .returning();

  type T = {
    p: string;
    title: string;
    status: string;
    type: string;
    priority: string;
    assignee: number | null;
    reviewer?: number | null;
    creator: number;
    due?: number | null;
    start?: number;
    milestone?: number;
    estimate?: string;
    description?: string;
    parent?: string;
  };
  const taskDefs: T[] = [
    { p: "PJ", title: "设计任务数据模型与编号规则", status: "done", type: "coordination", priority: "high", assignee: chenjie, reviewer: zhangwei, creator: zhangwei, due: -20, start: -30, milestone: m1.id, estimate: "8", description: "任务编号采用 `项目KEY-序号`，序号在项目内自增且不复用。\n\n需要覆盖：状态、类型、优先级、负责人、审核人、里程碑、起止日期、工时。" },
    { p: "PJ", title: "实现用户名密码登录与会话", status: "done", type: "decision", priority: "high", assignee: chenjie, reviewer: zhangwei, creator: lina, due: -12, start: -18, milestone: m1.id, estimate: "6" },
    { p: "PJ", title: "任务列表支持范围标签与筛选", status: "in_review", type: "decision", priority: "high", assignee: admin, reviewer: zhangwei, creator: lina, due: 2, start: -5, milestone: m1.id, estimate: "10", description: "范围：我负责 / 我创建 / 我审核 / 全部。\n\n筛选：项目、状态、优先级、负责人、截止日期。" },
    { p: "PJ", title: "工作台统计卡片", status: "in_progress", type: "decision", priority: "medium", assignee: admin, reviewer: lina, creator: lina, due: 4, start: -2, milestone: m1.id, estimate: "6" },
    { p: "PJ", title: "暗色模式下表格边框对比度不足", status: "todo", type: "site_issue", priority: "low", assignee: wangfang, reviewer: liuyang, creator: liuyang, due: 6, start: 3 },
    { p: "PJ", title: "知识库文档树拖拽排序", status: "todo", type: "decision", priority: "medium", assignee: wangfang, reviewer: admin, creator: lina, due: 30, start: 18, milestone: m2.id, estimate: "12" },
    { p: "PJ", title: "MCP Server 工具清单评审", status: "in_review", type: "coordination", priority: "urgent", assignee: zhangwei, reviewer: admin, creator: admin, due: -1, start: -6, milestone: m2.id, description: "评审 `/api/mcp` 暴露的工具列表与权限模型，确认与 REST API 一致。" },
    { p: "PJ", title: "变更日志记录字段级差异", status: "in_progress", type: "technical_issue", priority: "medium", assignee: chenjie, reviewer: admin, creator: zhangwei, due: -3, start: -8, estimate: "5" },
    { p: "PJ", title: "评论支持 Markdown 预览", status: "todo", type: "technical_issue", priority: "low", assignee: null, creator: wangfang, due: null },
    { p: "PJ", title: "Webhook 签名与重试策略", status: "todo", type: "decision", priority: "high", assignee: chenjie, reviewer: zhangwei, creator: admin, due: 20, start: 12, milestone: m2.id, estimate: "8" },
    { p: "PJ", title: "删除项目时提示关联任务数量", status: "cancelled", type: "technical_issue", priority: "low", assignee: wangfang, creator: lina, due: -10 },
    { p: "PJ", title: "范围标签页：我负责 / 我创建 / 我审核", status: "done", type: "coordination", priority: "medium", assignee: admin, creator: admin, due: -2, start: -5, parent: "任务列表支持范围标签与筛选" },
    { p: "PJ", title: "筛选条件写入 URL", status: "in_progress", type: "coordination", priority: "medium", assignee: admin, creator: admin, due: 1, start: -1, parent: "任务列表支持范围标签与筛选" },
    { p: "PJ", title: "空状态与加载骨架屏", status: "todo", type: "coordination", priority: "low", assignee: wangfang, creator: admin, due: 2, parent: "任务列表支持范围标签与筛选" },
    { p: "PJ", title: "部署文档：Docker Compose 自托管", status: "in_progress", type: "coordination", priority: "medium", assignee: admin, reviewer: zhangwei, creator: zhangwei, due: 7, start: 0, estimate: "3" },
    { p: "WEB", title: "首页首屏视觉稿", status: "done", type: "coordination", priority: "high", assignee: liuyang, reviewer: lina, creator: lina, due: -6, start: -14, milestone: m3.id, estimate: "16" },
    { p: "WEB", title: "首页组件开发与响应式适配", status: "in_progress", type: "decision", priority: "high", assignee: wangfang, reviewer: liuyang, creator: lina, due: 5, start: -4, milestone: m3.id, estimate: "24" },
    { p: "WEB", title: "移动端导航菜单无法关闭", status: "todo", type: "site_issue", priority: "urgent", assignee: wangfang, reviewer: admin, creator: zhaomin, due: -2, start: -4, description: "复现：iPhone Safari，打开菜单后点击遮罩无反应。" },
    { p: "WEB", title: "案例页文案整理", status: "in_review", type: "coordination", priority: "medium", assignee: zhaomin, reviewer: admin, creator: lina, due: 3, start: -3 },
    { p: "WEB", title: "接入访问统计与转化埋点", status: "todo", type: "decision", priority: "medium", assignee: admin, reviewer: lina, creator: zhaomin, due: -3, start: -7, estimate: "4" },
    { p: "WEB", title: "图片资源压缩与 CDN 配置", status: "todo", type: "technical_issue", priority: "low", assignee: null, creator: wangfang, due: 18 },
    { p: "WEB", title: "SEO 元信息与站点地图", status: "todo", type: "coordination", priority: "medium", assignee: zhaomin, creator: lina, due: -4 },
    { p: "MOB", title: "技术选型：React Native vs Flutter", status: "done", type: "coordination", priority: "high", assignee: chenjie, reviewer: zhangwei, creator: chenjie, due: -5, start: -10 },
    { p: "MOB", title: "登录与会话续期", status: "in_progress", type: "decision", priority: "high", assignee: chenjie, reviewer: admin, creator: chenjie, due: 9, start: -1, estimate: "8" },
    { p: "MOB", title: "任务详情页原型", status: "todo", type: "coordination", priority: "medium", assignee: lina, reviewer: chenjie, creator: chenjie, due: 6, start: 1 },
    { p: "MOB", title: "推送通知方案调研", status: "todo", type: "coordination", priority: "low", assignee: zhangwei, creator: admin, due: 25 },
    { p: "MOB", title: "离线缓存策略", status: "todo", type: "decision", priority: "medium", assignee: admin, reviewer: chenjie, creator: chenjie, due: 40, start: 26 },
    { p: "OPS", title: "数据库迁移演练", status: "done", type: "coordination", priority: "urgent", assignee: chenjie, reviewer: zhangwei, creator: zhangwei, due: -90 },
    { p: "OPS", title: "监控告警切换", status: "done", type: "coordination", priority: "high", assignee: zhangwei, creator: zhangwei, due: -80 },
  ];

  const statusNames: Record<string, string> = {
    in_progress: "进行中",
    in_review: "待审核",
    done: "已完成",
    cancelled: "已取消",
  };
  const seq: Record<string, number> = {};
  const created: { id: number; def: T }[] = [];
  for (const [i, t] of taskDefs.entries()) {
    seq[t.p] = (seq[t.p] ?? 0) + 1;
    const isDone = t.status === "done";
    const createdAt = hoursAgo(24 * (28 - i) + 3);
    const [row] = await tx
      .insert(s.tasks)
      .values({
        projectId: projectIds[t.p],
        number: seq[t.p],
        title: t.title,
        description: t.description ?? null,
        statusId: ctx.statuses[t.status],
        typeId: ctx.types[t.type],
        priorityId: ctx.priorities[t.priority],
        assigneeId: t.assignee,
        reviewerId: t.reviewer ?? null,
        creatorId: t.creator,
        milestoneId: t.milestone ?? null,
        parentId: t.parent ? created.find((c) => c.def.title === t.parent)!.id : null,
        startDate: t.start != null ? day(t.start) : null,
        dueDate: t.due != null ? day(t.due) : null,
        estimateHours: t.estimate ?? null,
        sortOrder: seq[t.p],
        completedAt: isDone ? hoursAgo(24 * 2) : null,
        createdAt,
        updatedAt: createdAt,
      })
      .returning();
    created.push({ id: row.id, def: t });
    await tx.insert(s.changeLogs).values({
      entityType: "task",
      entityId: row.id,
      projectId: projectIds[t.p],
      actorId: t.creator,
      action: "created",
      createdAt,
    });
    if (t.status !== "todo") {
      await tx.insert(s.changeLogs).values({
        entityType: "task",
        entityId: row.id,
        projectId: projectIds[t.p],
        actorId: t.assignee ?? t.creator,
        action: "updated",
        changes: [
          {
            field: "status",
            from: { id: ctx.statuses.todo, key: "todo", label: "待处理" },
            to: { id: ctx.statuses[t.status], key: t.status, label: statusNames[t.status] },
          },
        ],
        createdAt: hoursAgo(24 * Math.max(1, 20 - i)),
      });
    }
  }
  for (const [p, n] of Object.entries(seq)) {
    await tx.update(s.projects).set({ taskSeq: n }).where(eq(s.projects.id, projectIds[p]));
  }

  const find = (title: string) => created.find((c) => c.def.title === title)!.id;
  const commentDefs: { task: string; author: number; body: string; h: number }[] = [
    { task: "任务列表支持范围标签与筛选", author: lina, body: "筛选条件希望能记住上次的选择，下次打开时自动恢复。", h: 30 },
    { task: "任务列表支持范围标签与筛选", author: admin, body: "已通过 URL 参数保存筛选状态，可直接分享链接。麻烦 @张伟 审核一下。", h: 6 },
    { task: "任务列表支持范围标签与筛选", author: zhangwei, body: "收到，今天下班前看完。", h: 4 },
    { task: "MCP Server 工具清单评审", author: zhangwei, body: "初版清单已整理在知识库，主要覆盖项目、任务、评论、工时和知识库五类工具。", h: 50 },
    { task: "MCP Server 工具清单评审", author: admin, body: "用户与部门相关工具只对管理员开放，这一点需要在文档里写清楚。", h: 20 },
    { task: "移动端导航菜单无法关闭", author: wangfang, body: "定位到是遮罩层 z-index 问题，明天修复。", h: 10 },
    { task: "首页组件开发与响应式适配", author: liuyang, body: "平板断点的间距请参考设计稿第 3 页。", h: 15 },
    { task: "变更日志记录字段级差异", author: chenjie, body: "目前记录 field / from / to 三元组，前端负责本地化展示。", h: 26 },
  ];
  for (const c of commentDefs) {
    const taskId = find(c.task);
    const projectId = projectIds[created.find((x) => x.id === taskId)!.def.p];
    const [row] = await tx
      .insert(s.comments)
      .values({ taskId, authorId: c.author, body: c.body, createdAt: hoursAgo(c.h) })
      .returning();
    await tx.insert(s.changeLogs).values({
      entityType: "task",
      entityId: taskId,
      projectId,
      actorId: c.author,
      action: "commented",
      meta: { commentId: row.id },
      createdAt: hoursAgo(c.h),
    });
  }

  await seedProjectViewsDemo(tx, { projectIds, find, users: { admin, zhangwei, lina, wangfang, chenjie, liuyang, zhaomin } });

  await tx.insert(s.docs).values([
    { scope: "org", title: "新人入职指南", contentText: "欢迎加入！这里汇总了常用工具与流程。", authorId: admin, updatedById: admin, sortOrder: 1 },
    { scope: "department", departmentId: rd.id, title: "研发规范", contentText: "分支命名、代码评审与发布流程。", authorId: zhangwei, updatedById: zhangwei, sortOrder: 1 },
  ]);

  await seedKnowledgeDemo(tx);
}


/** Labels, dependencies, work logs and custom fields for the board, timeline and hours views. */
async function seedProjectViewsDemo(
  tx: Tx,
  { projectIds, find, users: u }: { projectIds: Record<string, number>; find: (title: string) => number; users: Record<string, number> },
) {
  const labelRows = await tx
    .insert(s.labels)
    .values([
      { projectId: null, name: "客户反馈", color: "#ec4899" },
      { projectId: projectIds.PJ, name: "前端", color: "#0ea5e9" },
      { projectId: projectIds.PJ, name: "后端", color: "#8b5cf6" },
      { projectId: projectIds.PJ, name: "体验", color: "#f59e0b" },
      { projectId: projectIds.PJ, name: "文档", color: "#64748b" },
      { projectId: projectIds.WEB, name: "设计", color: "#f43f5e" },
      { projectId: projectIds.WEB, name: "SEO", color: "#10b981" },
    ])
    .returning();
  const label = (name: string) => labelRows.find((l) => l.name === name)!.id;
  const tagged: [string, string[]][] = [
    ["任务列表支持范围标签与筛选", ["前端", "体验"]],
    ["工作台统计卡片", ["前端"]],
    ["暗色模式下表格边框对比度不足", ["前端", "体验", "客户反馈"]],
    ["知识库文档树拖拽排序", ["前端"]],
    ["MCP Server 工具清单评审", ["后端", "文档"]],
    ["变更日志记录字段级差异", ["后端"]],
    ["Webhook 签名与重试策略", ["后端"]],
    ["部署文档：Docker Compose 自托管", ["文档"]],
    ["评论支持 Markdown 预览", ["前端", "客户反馈"]],
    ["首页首屏视觉稿", ["设计"]],
    ["首页组件开发与响应式适配", ["设计"]],
    ["移动端导航菜单无法关闭", ["客户反馈"]],
    ["SEO 元信息与站点地图", ["SEO"]],
  ];
  await tx.insert(s.taskLabels).values(tagged.flatMap(([title, names]) => names.map((n) => ({ taskId: find(title), labelId: label(n) }))));

  await tx.insert(s.taskDependencies).values([
    { taskId: find("Webhook 签名与重试策略"), dependsOnId: find("MCP Server 工具清单评审"), type: "blocks" as const },
    { taskId: find("部署文档：Docker Compose 自托管"), dependsOnId: find("工作台统计卡片"), type: "blocks" as const },
    { taskId: find("知识库文档树拖拽排序"), dependsOnId: find("任务列表支持范围标签与筛选"), type: "blocks" as const },
    { taskId: find("首页组件开发与响应式适配"), dependsOnId: find("首页首屏视觉稿"), type: "blocks" as const },
    { taskId: find("评论支持 Markdown 预览"), dependsOnId: find("变更日志记录字段级差异"), type: "relates" as const },
  ]);

  const logs: [string, string, number, string, number, string?][] = [
    ["PJ", "设计任务数据模型与编号规则", u.chenjie, "6.5", -22, "完成 ER 图与迁移脚本"],
    ["PJ", "实现用户名密码登录与会话", u.chenjie, "5", -14, "会话表与 cookie 签发"],
    ["PJ", "任务列表支持范围标签与筛选", u.admin, "3", -4, "范围标签页"],
    ["PJ", "任务列表支持范围标签与筛选", u.admin, "4", -1, "筛选条件与 URL 同步"],
    ["PJ", "工作台统计卡片", u.admin, "2.5", -2],
    ["PJ", "工作台统计卡片", u.admin, "3", 0, "统计查询优化"],
    ["PJ", "MCP Server 工具清单评审", u.zhangwei, "2", -5, "整理工具清单"],
    ["PJ", "MCP Server 工具清单评审", u.zhangwei, "1.5", -3],
    ["PJ", "变更日志记录字段级差异", u.chenjie, "4", -6],
    ["PJ", "变更日志记录字段级差异", u.chenjie, "3.5", -3, "字段差异计算"],
    ["PJ", "部署文档：Docker Compose 自托管", u.admin, "1.5", 0],
    ["PJ", "暗色模式下表格边框对比度不足", u.wangfang, "1", -1, "排查对比度"],
    ["WEB", "首页首屏视觉稿", u.liuyang, "6", -10],
    ["WEB", "首页首屏视觉稿", u.liuyang, "5", -8, "第二版视觉稿"],
    ["WEB", "首页组件开发与响应式适配", u.wangfang, "6", -3],
    ["WEB", "首页组件开发与响应式适配", u.wangfang, "7", -2, "平板断点适配"],
    ["WEB", "案例页文案整理", u.zhaomin, "3", -1],
    ["WEB", "移动端导航菜单无法关闭", u.wangfang, "1.5", 0, "定位遮罩层问题"],
  ];
  await tx.insert(s.workLogs).values(
    logs.map(([p, title, userId, hours, offset, note]) => ({ projectId: projectIds[p], taskId: find(title), userId, hours, workDate: day(offset), note: note ?? null })),
  );
  await tx.insert(s.workLogs).values({ projectId: projectIds.PJ, taskId: null, userId: u.lina, hours: "2", workDate: day(-2), note: "需求评审会" });

  await tx.insert(s.customFieldDefs).values([
    { key: "story_points", name: "故事点", type: "number", sortOrder: 2 },
    { key: "customer", name: "客户", type: "text", projectId: projectIds.WEB, sortOrder: 3 },
  ]);
  await tx.update(s.tasks).set({ customFields: { story_points: 5 } }).where(eq(s.tasks.id, find("任务列表支持范围标签与筛选")));
  await tx.update(s.tasks).set({ customFields: { story_points: 2, occurrence_stage: "construction" } }).where(eq(s.tasks.id, find("移动端导航菜单无法关闭")));
}
