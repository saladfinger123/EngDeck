import "server-only";
import type { ToolDef } from "../define";
import { userTools } from "./admin";
import { attachmentTools, commentTools, dashboardTools } from "./collaboration";
import { customFieldTools } from "./custom-fields";
import { dependencyTools } from "./dependencies";
import { docTools } from "./docs";
import { handoffTools } from "./handoffs";
import { followUpTools } from "./follow-ups";
import { labelTools } from "./labels";
import { milestoneTools } from "./milestones";
import { projectTools } from "./projects";
import { taskTools } from "./tasks";
import { weeklyReportTools } from "./weekly-reports";
import { workLogTools } from "./work-logs";

/**
 * Every MCP tool exposed at /api/mcp. Phase 1 tools cover projects/tasks/comments;
 * phase 2 adds milestones, work logs, labels, dependencies and custom fields;
 * phase 3 adds wiki docs, handovers and weekly reports; phase 4 adds attachments.
 */
export const allTools: ToolDef[] = [
  ...dashboardTools,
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
  ...userTools,
];
