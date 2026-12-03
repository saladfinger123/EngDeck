/**
 * Webhook event names are `${entityType}.${action}` as recorded by `logChange`, so any
 * new change-log action is deliverable without registering it here. This list only
 * drives the checkboxes in the webhook form; extend it when a module adds actions.
 */
export const WEBHOOK_EVENT_GROUPS: { group: string; events: string[] }[] = [
  {
    group: "task",
    events: [
      "task.created",
      "task.updated",
      "task.deleted",
      "task.imported",
      "task.commented",
      "task.attachment_added",
      "task.attachment_removed",
      "task.follow_up_added",
      "task.closure_recorded",
      "task.daily_digest",
    ],
  },
  {
    group: "handoff",
    events: ["handoff.created", "handoff.responded"],
  },
  {
    group: "doc",
    events: ["doc.created", "doc.updated", "doc.deleted", "doc.restored"],
  },
  {
    group: "proposal",
    events: ["proposal.created", "proposal.applied"],
  },
  {
    group: "project",
    events: ["project.created", "project.updated", "project.archived", "project.restored", "project.member_added", "project.member_removed"],
  },
  { group: "user", events: ["user.created", "user.updated", "user.imported"] },
  { group: "department", events: ["department.created", "department.updated", "department.deleted"] },
];

export const ALL_EVENTS = "*";
export const KNOWN_WEBHOOK_EVENTS = WEBHOOK_EVENT_GROUPS.flatMap((g) => g.events);
