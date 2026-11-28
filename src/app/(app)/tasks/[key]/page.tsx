import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getActor, isAdmin } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { customFieldsForProject } from "@/server/services/custom-fields";
import { labelsForTasks, listLabels } from "@/server/services/labels";
import { listMilestones } from "@/server/services/milestones";
import { listMembers, memberRole } from "@/server/services/projects";
import { getTask } from "@/server/services/tasks";
import { TaskDetail } from "./task-detail";
import {
  TaskSecondaryDocs,
  TaskSecondaryDocsSkeleton,
  TaskSecondaryMain,
  TaskSecondaryMainSkeleton,
  TaskSecondaryTime,
  TaskSecondaryTimeSkeleton,
} from "./task-secondary";

async function load(key: string) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  try {
    const task = await getTask(actor, key);
    const [members, labels, projectLabels, customFields, milestones, role, parent] = await Promise.all([
      listMembers(actor, task.project.id),
      labelsForTasks([task.id]),
      listLabels(actor, task.project.id),
      customFieldsForProject(actor, task.project.id),
      listMilestones(actor, task.project.id),
      isAdmin(actor) ? Promise.resolve("admin" as const) : memberRole(task.project.id, actor.user.id),
      task.parentId ? getTask(actor, task.parentId).catch(() => null) : null,
    ]);
    return {
      actor,
      task,
      members,
      extras: {
        labels: labels.get(task.id) ?? [],
        projectLabels,
        customFields,
        milestones,
        canManage: isAdmin(actor) || role === "owner" || role === "admin",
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
  const decodedKey = decodeURIComponent(key);
  const actor = await getActor();
  if (!actor) return {};
  const task = await getTask(actor, decodedKey).catch(() => null);
  return { title: task ? `${task.key} ${task.title}` : decodedKey };
}

export default async function TaskPage({ params }: PageProps<"/tasks/[key]">) {
  const { key } = await params;
  const decodedKey = decodeURIComponent(key);
  const { actor, task, members, extras } = await load(decodedKey);
  const archived = task.project.status === "archived";
  const editable = task.canEdit && !archived;
  return (
    <TaskDetail
      task={task}
      members={members}
      extras={extras}
      secondarySlot={
        <Suspense fallback={<TaskSecondaryMainSkeleton />}>
          <TaskSecondaryMain actor={actor} task={task} members={members} editable={editable} />
        </Suspense>
      }
      timeSlot={
        <Suspense fallback={<TaskSecondaryTimeSkeleton />}>
          <TaskSecondaryTime
            actor={actor}
            taskId={task.id}
            taskKey={task.key}
            estimateHours={task.estimateHours}
            editable={editable}
            canManage={extras.canManage}
          />
        </Suspense>
      }
      linkedDocsSlot={
        <Suspense fallback={<TaskSecondaryDocsSkeleton />}>
          <TaskSecondaryDocs
            actor={actor}
            taskId={task.id}
            taskKey={task.key}
            taskTitle={task.title}
            projectId={task.project.id}
            editable={editable}
          />
        </Suspense>
      }
    />
  );
}
