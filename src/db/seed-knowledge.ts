import { eq, inArray, isNull } from "drizzle-orm";
import type { Tx } from "./index";
import * as s from "./schema";

type Node = Record<string, unknown>;

const text = (t: string, bold = false): Node => ({ type: "text", text: t, ...(bold ? { marks: [{ type: "bold" }] } : {}) });
const p = (t: string): Node => ({ type: "paragraph", content: [text(t)] });
const h = (level: number, t: string): Node => ({ type: "heading", attrs: { level }, content: [text(t)] });
const ul = (items: string[]): Node => ({
  type: "bulletList",
  content: items.map((i) => ({ type: "listItem", content: [p(i)] })),
});
const todo = (items: [string, boolean][]): Node => ({
  type: "taskList",
  content: items.map(([i, checked]) => ({ type: "taskItem", attrs: { checked }, content: [p(i)] })),
});
const doc = (...content: Node[]) => ({ type: "doc", content });

function plain(node: unknown): string {
  const out: string[] = [];
  const walk = (n: Node) => {
    if (typeof n.text === "string") out.push(n.text);
    (n.content as Node[] | undefined)?.forEach(walk);
    if (n.type && n.type !== "text") out.push("\n");
  };
  walk(node as Node);
  return out.join("").replace(/\n{2,}/g, "\n").trim();
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000);

function monday(offsetWeeks: number) {
  const d = new Date();
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow + offsetWeeks * 7);
  return d.toISOString().slice(0, 10);
}

/** Demo content for the knowledge base, handovers, weekly reports, inbox and messages. */
export async function seedKnowledgeDemo(tx: Tx) {
  const users = await tx.select({ id: s.users.id, username: s.users.username }).from(s.users);
  const u = Object.fromEntries(users.map((x) => [x.username, x.id])) as Record<string, number>;
  const projects = await tx.select({ id: s.projects.id, key: s.projects.key }).from(s.projects);
  const pj = Object.fromEntries(projects.map((x) => [x.key, x.id])) as Record<string, number>;
  const depts = await tx.select({ id: s.departments.id, name: s.departments.name }).from(s.departments);
  const rd = depts.find((d) => d.name === "研发部")?.id;
  const tasks = await tx
    .select({ id: s.tasks.id, title: s.tasks.title, projectId: s.tasks.projectId })
    .from(s.tasks)
    .where(isNull(s.tasks.deletedAt));
  const task = (title: string) => tasks.find((t) => t.title === title)?.id;
  if (!u.admin || !u.zhangwei || !pj.PJ || !rd) return;

  const existing = await tx.select({ id: s.docs.id, title: s.docs.title }).from(s.docs).where(isNull(s.docs.deletedAt));

  type DocDef = {
    key: string;
    scope: "org" | "department" | "project";
    parent?: string;
    projectId?: number;
    departmentId?: number;
    title: string;
    content: Node;
    author: number;
    h: number;
    sort: number;
  };
  const defs: DocDef[] = [
    {
      key: "onboarding",
      scope: "org",
      title: "新人入职指南",
      author: u.admin,
      h: 24 * 20,
      sort: 1,
      content: doc(
        h(1, "欢迎加入"),
        p("这里汇总了第一周需要完成的事项、常用工具与沟通约定。"),
        h(2, "第一周清单"),
        todo([
          ["领取账号并修改初始密码", true],
          ["加入所属部门与项目", true],
          ["阅读《研发规范》与《产品需求模板》", false],
          ["完成第一个小任务并提交审核", false],
        ]),
        h(2, "沟通约定"),
        ul(["任务相关讨论直接在任务评论里进行，便于留痕", "跨人交接使用「交接单」，对方确认后任务自动转交", "每周五前在项目页提交周报"]),
      ),
    },
    {
      key: "handbook",
      scope: "org",
      title: "公司制度与流程",
      author: u.admin,
      h: 24 * 18,
      sort: 2,
      content: doc(h(1, "公司制度与流程"), p("本目录收录考勤、报销、采购等通用流程。")),
    },
    {
      key: "expense",
      scope: "org",
      parent: "handbook",
      title: "差旅与报销流程",
      author: u.lina ?? u.admin,
      h: 24 * 9,
      sort: 1,
      content: doc(h(2, "报销步骤"), ul(["出行前在 OA 提交差旅申请", "返程后 7 个工作日内上传票据", "直属负责人审批后由财务统一打款"])),
    },
    {
      key: "rd-standard",
      scope: "department",
      departmentId: rd,
      title: "研发规范",
      author: u.zhangwei,
      h: 24 * 12,
      sort: 1,
      content: doc(
        h(1, "研发规范"),
        h(2, "分支命名"),
        ul(["feature/PJ-123-short-title", "fix/PJ-456-short-title", "release/2.0.x"]),
        h(2, "代码评审"),
        p("所有合并请求至少需要一位评审人通过；涉及数据库迁移的改动需要技术负责人确认。"),
        h(2, "发布流程"),
        todo([
          ["合并到 main 前通过类型检查与 Lint", true],
          ["预发环境验证核心路径", true],
          ["发布后 30 分钟内观察错误率", false],
        ]),
      ),
    },
    {
      key: "arch",
      scope: "project",
      projectId: pj.PJ,
      title: "EngDeck 2.0 架构说明",
      author: u.zhangwei,
      h: 30,
      sort: 1,
      content: doc(
        h(1, "架构概览"),
        p("EngDeck 采用 Next.js 全栈单体：页面由服务端组件加载数据，所有写操作通过 /api/v1 下的 REST 接口，并共用同一层服务代码。"),
        h(2, "关键约定"),
        ul(["任务编号：项目 KEY + 项目内自增序号，不复用", "字段级变更日志统一写入 change_logs", "站内通知与动态均由服务层在事务内产生"]),
        h(2, "待办"),
        todo([
          ["完成 MCP 工具清单评审", false],
          ["补充 Webhook 签名说明", false],
        ]),
      ),
    },
    {
      key: "prd",
      scope: "project",
      projectId: pj.PJ,
      title: "知识库产品需求",
      author: u.lina ?? u.admin,
      h: 48,
      sort: 2,
      content: doc(
        h(1, "知识库需求"),
        p("目标：让团队的文档、任务与周报留在同一个地方，并且能被快速找到。"),
        ul(["组织 / 部门 / 项目三级文档空间", "收藏与关注，关注的文档更新后收到通知", "任务可以关联文档，文档页可反查关联任务"]),
      ),
    },
    {
      key: "retro",
      scope: "project",
      projectId: pj.PJ,
      parent: "prd",
      title: "Alpha 内测复盘",
      author: u.lina ?? u.admin,
      h: 6,
      sort: 1,
      content: doc(h(2, "做得好"), ul(["核心流程提前两天可用", "评审节奏稳定"]), h(2, "需要改进"), ul(["暗色模式细节遗漏较多", "需求变更没有及时同步到文档"])),
    },
    {
      key: "web-brief",
      scope: "project",
      projectId: pj.WEB,
      title: "官网改版设计简报",
      author: u.liuyang ?? u.admin,
      h: 72,
      sort: 1,
      content: doc(h(1, "设计简报"), p("以转化为核心：首屏一句话讲清价值，主按钮只保留一个。"), ul(["品牌色保持不变", "首屏图片压缩后小于 150KB", "移动端优先"])),
    },
  ];

  const idByKey: Record<string, number> = {};
  const keyedTitles = new Map(defs.map((d) => [d.title, d.key]));
  for (const e of existing) {
    const k = keyedTitles.get(e.title);
    if (k) idByKey[k] = e.id;
  }

  for (const d of defs) {
    const body = { content: d.content, contentText: plain(d.content) };
    if (idByKey[d.key]) {
      await tx.update(s.docs).set({ ...body, updatedAt: hoursAgo(d.h) }).where(eq(s.docs.id, idByKey[d.key]));
      continue;
    }
    const [row] = await tx
      .insert(s.docs)
      .values({
        scope: d.scope,
        departmentId: d.departmentId ?? null,
        projectId: d.projectId ?? null,
        parentId: d.parent ? idByKey[d.parent] : null,
        title: d.title,
        ...body,
        authorId: d.author,
        updatedById: d.author,
        sortOrder: d.sort,
        createdAt: hoursAgo(d.h + 24),
        updatedAt: hoursAgo(d.h),
      })
      .returning({ id: s.docs.id });
    idByKey[d.key] = row.id;
    await tx.insert(s.changeLogs).values({
      entityType: "doc",
      entityId: row.id,
      projectId: d.projectId ?? null,
      actorId: d.author,
      action: "created",
      meta: { title: d.title },
      createdAt: hoursAgo(d.h + 24),
    });
    await tx.insert(s.changeLogs).values({
      entityType: "doc",
      entityId: row.id,
      projectId: d.projectId ?? null,
      actorId: d.author,
      action: "updated",
      meta: { title: d.title },
      createdAt: hoursAgo(d.h),
    });
  }

  const admin = u.admin;
  const flags = (table: typeof s.docFavorites | typeof s.docFollows, keys: string[], user = admin) =>
    tx.insert(table).values(keys.map((k) => ({ userId: user, docId: idByKey[k] }))).onConflictDoNothing();
  await flags(s.docFavorites, ["onboarding", "arch"]);
  await flags(s.docFollows, ["arch", "prd", "rd-standard"]);
  await tx
    .insert(s.docVisits)
    .values(
      ["arch", "prd", "rd-standard", "onboarding", "retro"].map((k, i) => ({ userId: admin, docId: idByKey[k], visitedAt: hoursAgo(i * 5 + 1) })),
    )
    .onConflictDoNothing();

  const linkDefs: [string, string][] = [
    ["MCP Server 工具清单评审", "arch"],
    ["知识库文档树拖拽排序", "prd"],
    ["部署文档：Docker Compose 自托管", "arch"],
    ["首页首屏视觉稿", "web-brief"],
  ];
  for (const [title, key] of linkDefs) {
    const taskId = task(title);
    if (taskId) await tx.insert(s.taskDocs).values({ taskId, docId: idByKey[key] }).onConflictDoNothing();
  }

  const richDesc = [
    {
      title: "任务列表支持范围标签与筛选",
      html: "<p>范围：<strong>我负责 / 我创建 / 我审核 / 全部</strong>。</p><ul><li><p>筛选：项目、状态、优先级、负责人、截止日期</p></li><li><p>URL 保持筛选状态，刷新不丢失</p></li></ul>",
    },
  ];
  for (const r of richDesc) {
    const id = task(r.title);
    if (id) await tx.update(s.tasks).set({ description: r.html }).where(eq(s.tasks.id, id));
  }

  const handoffTask = task("变更日志记录字段级差异");
  if (handoffTask && u.chenjie) {
    await tx.insert(s.handoffs).values([
      {
        taskId: handoffTask,
        round: 1,
        fromUserId: u.chenjie,
        toUserId: u.wangfang,
        content: "<p>后端字段差异已完成，前端展示部分请接手。</p><ul><li><p>接口：<code>GET /api/v1/tasks/:key/activity</code></p></li></ul>",
        status: "rejected",
        respondedAt: hoursAgo(30),
        createdAt: hoursAgo(48),
      },
      {
        taskId: handoffTask,
        round: 2,
        fromUserId: u.chenjie,
        toUserId: u.zhangwei,
        content: "<p>补充了接口文档与示例响应，请技术负责人确认后接手收尾。</p>",
        status: "pending",
        createdAt: hoursAgo(5),
      },
    ]);
  }

  const reportDefs: { project: string; user: string; week: number; html: string }[] = [
    {
      project: "PJ",
      user: "chenjie",
      week: 0,
      html: "<h3>本周完成</h3><ul><li><p>变更日志字段级差异后端</p></li></ul><h3>下周计划</h3><ul><li><p>Webhook 签名与重试策略</p></li></ul>",
    },
    {
      project: "PJ",
      user: "wangfang",
      week: 0,
      html: "<h3>本周完成</h3><ul><li><p>暗色模式边框对比度排查</p></li></ul><h3>风险</h3><p>文档树拖拽依赖设计稿，尚未确认。</p>",
    },
    {
      project: "PJ",
      user: "lina",
      week: -1,
      html: "<h3>本周完成</h3><ul><li><p>知识库需求评审完成</p></li><li><p>Alpha 内测范围冻结</p></li></ul>",
    },
    {
      project: "WEB",
      user: "wangfang",
      week: 0,
      html: "<h3>本周完成</h3><ul><li><p>首页组件开发 60%</p></li></ul>",
    },
  ];
  for (const r of reportDefs) {
    if (!u[r.user] || !pj[r.project]) continue;
    await tx
      .insert(s.weeklyReports)
      .values({ projectId: pj[r.project], userId: u[r.user], weekStart: monday(r.week), content: r.html })
      .onConflictDoNothing();
  }

  const note = (userId: number, actorId: number | undefined, type: string, taskTitle: string, h: number, read: boolean, extra: Record<string, unknown> = {}) => {
    const t = tasks.find((x) => x.title === taskTitle);
    const proj = projects.find((x) => x.id === t?.projectId);
    if (!t || !proj || !actorId) return null;
    return {
      userId,
      actorId,
      type,
      entityType: "task" as const,
      entityId: t.id,
      data: { taskKey: undefined as string | undefined, title: taskTitle, projectKey: proj.key, ...extra },
      readAt: read ? hoursAgo(h - 1) : null,
      createdAt: hoursAgo(h),
    };
  };

  const keyRows = await tx
    .select({ id: s.tasks.id, number: s.tasks.number, projectId: s.tasks.projectId })
    .from(s.tasks)
    .where(inArray(s.tasks.id, tasks.map((t) => t.id)));
  const keyOf = (id: number) => {
    const row = keyRows.find((r) => r.id === id);
    const proj = projects.find((x) => x.id === row?.projectId);
    return row && proj ? `${proj.key}-${row.number}` : "";
  };

  const rawNotes = [
    note(admin, u.lina, "task_assigned", "工作台统计卡片", 2, false),
    note(admin, u.zhangwei, "task_review", "MCP Server 工具清单评审", 4, false),
    note(admin, u.wangfang, "task_commented", "任务列表支持范围标签与筛选", 7, false, { excerpt: "筛选条件的 URL 同步我已经处理好了，麻烦看一下。" }),
    note(admin, u.zhaomin, "task_review", "案例页文案整理", 26, true),
    note(admin, u.chenjie, "task_commented", "部署文档：Docker Compose 自托管", 50, true, { excerpt: "补充了 Postgres 数据卷的备份说明。" }),
  ];
  const rows = rawNotes.filter((n): n is NonNullable<typeof n> => !!n).map((n) => ({ ...n, data: { ...n.data, taskKey: keyOf(n.entityId) } }));
  const arch = idByKey.arch;
  rows.push({
    userId: admin,
    actorId: u.zhangwei,
    type: "doc_updated",
    entityType: "doc" as never,
    entityId: arch,
    data: { docId: arch, title: "EngDeck 2.0 架构说明" } as never,
    readAt: null as never,
    createdAt: hoursAgo(9),
  } as never);
  if (handoffTask) {
    rows.push({
      userId: u.zhangwei,
      actorId: u.chenjie,
      type: "handoff_received",
      entityType: "task" as const,
      entityId: handoffTask,
      data: { taskKey: keyOf(handoffTask), title: "变更日志记录字段级差异", projectKey: "PJ" },
      readAt: null,
      createdAt: hoursAgo(5),
    } as never);
  }
  if (rows.length) await tx.insert(s.notifications).values(rows as never);

  const chat: [string, string, string, number, boolean][] = [
    ["lina", "admin", "周五的评审会你能参加吗？想把知识库的范围再对一下。", 30, true],
    ["admin", "lina", "可以，下午两点之后都行。", 29, true],
    ["lina", "admin", "好，那就定 15:00。我会把 PRD 文档先更新好，你可以先看一下。", 28, true],
    ["zhangwei", "admin", "MCP 工具清单的评审意见我写在任务评论里了，有空看下。", 5, false],
    ["wangfang", "admin", "暗色模式的表格边框我今天修，修完提审核。", 2, false],
  ];
  for (const [from, to, body, h, read] of chat) {
    if (!u[from] || !u[to]) continue;
    await tx.insert(s.messages).values({ fromUserId: u[from], toUserId: u[to], body, readAt: read ? hoursAgo(h - 1) : null, createdAt: hoursAgo(h) });
  }

}
