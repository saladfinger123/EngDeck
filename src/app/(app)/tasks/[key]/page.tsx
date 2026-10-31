import { notFound, redirect } from "next/navigation";
import { getActor } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { taskActivity } from "@/server/services/activity";
import { listComments } from "@/server/services/comments";
import { customFieldsForProject } from "@/server/services/custom-fields";
import { listHandoffs } from "@/server/services/handoffs";
import { listTaskFollowUps } from "@/server/services/follow-ups";
import { listTaskClosures } from "@/server/services/closures";
import { labelsForTasks, listLabels } from "@/server/services/labels";
import { listMilestones } from "@/server/services/milestones";
import { getProject, listMembers } from "@/server/services/projects";
import { listTaskDocs } from "@/server/services/task-docs";
import { listDependencies, listSubtasks } from "@/server/services/task-relations";
import { getTask } from "@/server/services/tasks";
import { listTaskWorkLogs } from "@/server/services/work-logs";
import { TaskDetail } from "./task-detail";

async function load(key: string) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  try {
    const task = await getTask(actor, key);
    const [
      comments,
      activity,
      members,
      subtasks,
      dependencies,
      labels,
      projectLabels,
      workLogs,
      customFields,
      milestones,
      project,
      parent,
      handoffs,
      linkedDocs,
      followUps,
      closures,
    ] = await Promise.all([
      listComments(actor, task.id),
      taskActivity(actor, task.id),
      listMembers(actor, task.project.id),
      listSubtasks(actor, task.id),
      listDependencies(actor, task.id),
      labelsForTasks([task.id]),
      listLabels(actor, task.project.id),
      listTaskWorkLogs(actor, task.id),
      customFieldsForProject(actor, task.project.id),
      listMilestones(actor, task.project.id),
      getProject(actor, task.project.id),
      task.parentId ? getTask(actor, task.parentId).catch(() => null) : null,
      listHandoffs(actor, task.id),
      listTaskDocs(actor, task.id),
      listTaskFollowUps(actor, task.id),
      listTaskClosures(actor, task.id),
    ]);
    return {
      task,
      comments,
      activity,
      members,
      handoffs,
      linkedDocs,
      followUps,
      closures,
      extras: {
        subtasks,
        dependencies,
        labels: labels.get(task.id) ?? [],
        projectLabels,
        workLogs,
        customFields,
        milestones,
        canManage: project.canManage,
        parent: parent ? { key: parent.key, title: parent.title } : null,
      },
    };
  } catch (err) {
    if (err instanceof ApiError && err.code === "not_found") notFound();
    throw err;
  }
}

export async function generateMetadata({ params }: PageProps<"/tasks/[key]">) {
  const { key } = await params;
  const actor = await getActor();
  if (!actor) return {};
  const task = await getTask(actor, key).catch(() => null);
  return { title: task ? `${task.key} ${task.title}` : key };
}

export default async function TaskPage({ params }: PageProps<"/tasks/[key]">) {
  const { key } = await params;
  const data = await load(decodeURIComponent(key));
  return <TaskDetail {...data} />;
}
