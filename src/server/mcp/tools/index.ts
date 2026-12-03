import "server-only";
import type { McpToolset, ToolDef } from "../define";
import { userTools } from "./admin";
import { attachmentTools, commentTools, dashboardTools, notificationTools, searchTools } from "./collaboration";
import { customFieldTools } from "./custom-fields";
import { dependencyTools } from "./dependencies";
import { docTools } from "./docs";
import { followUpTools } from "./follow-ups";
import { handoffTools } from "./handoffs";
import { labelTools } from "./labels";
import { milestoneTools } from "./milestones";
import { projectTools } from "./projects";
import { proposalTools } from "./proposals";
import { taskTools } from "./tasks";
import { templateTools } from "./templates";
import { weeklyReportTools } from "./weekly-reports";
import { workLogTools } from "./work-logs";

export const TOOLSET_BY_TOOL_NAME: Record<string, McpToolset> = {
  // core (7)
  whoami: "core",
  get_dashboard: "core",
  global_search: "core",
  list_projects: "core",
  list_task_options: "core",
  list_users: "core",
  list_disciplines: "core",

  // tasks (29)
  search_tasks: "tasks",
  get_task: "tasks",
  create_task: "tasks",
  update_task: "tasks",
  bulk_update_tasks: "tasks",
  move_task: "tasks",
  delete_task: "tasks",
  get_task_history: "tasks",
  list_subtasks: "tasks",
  list_dependencies: "tasks",
  add_dependency: "tasks",
  remove_dependency: "tasks",
  list_labels: "tasks",
  create_label: "tasks",
  update_label: "tasks",
  delete_label: "tasks",
  get_task_labels: "tasks",
  set_task_labels: "tasks",
  list_custom_fields: "tasks",
  get_task_custom_fields: "tasks",
  set_task_custom_fields: "tasks",
  list_comments: "tasks",
  add_comment: "tasks",
  list_attachments: "tasks",
  upload_attachment: "tasks",
  download_attachment: "tasks",
  delete_attachment: "tasks",
  list_task_templates: "tasks",
  apply_task_template: "tasks",

  // follow_ups (13)
  list_task_follow_ups: "follow_ups",
  add_task_follow_up: "follow_ups",
  batch_add_follow_ups: "follow_ups",
  list_task_closures: "follow_ups",
  list_handoffs: "follow_ups",
  create_handoff: "follow_ups",
  respond_handoff: "follow_ups",
  withdraw_handoff: "follow_ups",
  list_notifications: "follow_ups",
  mark_notifications_read: "follow_ups",
  list_external_parties: "follow_ups",
  upsert_external_party: "follow_ups",
  get_external_chase_list: "follow_ups",

  // docs (24)
  get_project_context: "docs",
  list_doc_spaces: "docs",
  list_doc_tree: "docs",
  list_docs: "docs",
  search_docs: "docs",
  get_doc: "docs",
  list_doc_revisions: "docs",
  get_doc_revision: "docs",
  restore_doc_revision: "docs",
  create_doc: "docs",
  update_doc: "docs",
  append_doc: "docs",
  distill_task_to_doc: "docs",
  init_project_doc_skeleton: "docs",
  delete_doc: "docs",
  set_doc_flag: "docs",
  list_task_docs: "docs",
  link_task_doc: "docs",
  unlink_task_doc: "docs",
  list_doc_tasks: "docs",
  list_deleted_docs: "docs",
  restore_doc: "docs",
  export_doc_markdown: "docs",
  lint_project_docs: "docs",

  // projects (14)
  get_project: "projects",
  create_project: "projects",
  update_project: "projects",
  archive_project: "projects",
  restore_project: "projects",
  add_project_member: "projects",
  remove_project_member: "projects",
  get_project_activity: "projects",
  get_project_workload: "projects",
  list_milestones: "projects",
  get_milestone: "projects",
  create_milestone: "projects",
  update_milestone: "projects",
  delete_milestone: "projects",

  // reports (9)
  list_weekly_reports: "reports",
  weekly_report_draft: "reports",
  upsert_weekly_report: "reports",
  project_weekly_rollup: "reports",
  list_task_work_logs: "reports",
  list_project_work_logs: "reports",
  log_work: "reports",
  update_work_log: "reports",
  delete_work_log: "reports",

  // proposals (4)
  submit_proposal_batch: "proposals",
  list_proposals: "proposals",
  get_proposal: "proposals",
  withdraw_proposal: "proposals",

  // admin (10)
  list_departments: "admin",
  create_user: "admin",
  update_user: "admin",
  delete_user: "admin",
  create_department: "admin",
  update_department: "admin",
  delete_department: "admin",
  create_custom_field: "admin",
  update_custom_field: "admin",
  delete_custom_field: "admin",
};

function withToolset(tool: ToolDef): ToolDef {
  const toolset = TOOLSET_BY_TOOL_NAME[tool.name];
  if (!toolset) {
    throw new Error(`Missing MCP toolset mapping for tool "${tool.name}"`);
  }
  return tool.toolset === toolset ? tool : { ...tool, toolset };
}

/**
 * Every MCP tool exposed at /api/mcp.
 */
export const allTools: ToolDef[] = [
  ...dashboardTools,
  ...searchTools,
  ...notificationTools,
  ...projectTools,
  ...taskTools,
  ...commentTools,
  ...attachmentTools,
  ...milestoneTools,
  ...workLogTools,
  ...labelTools,
  ...dependencyTools,
  ...customFieldTools,
  ...docTools,
  ...handoffTools,
  ...followUpTools,
  ...weeklyReportTools,
  ...templateTools,
  ...proposalTools,
  ...userTools,
].map(withToolset);
