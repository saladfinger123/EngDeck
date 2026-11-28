import type { Actor } from "@/server/auth";
import { Skeleton } from "@/components/ui/skeleton";
import { taskActivity } from "@/server/services/activity";
import { listTaskClosures } from "@/server/services/closures";
import { listComments } from "@/server/services/comments";
import { listTaskFollowUps } from "@/server/services/follow-ups";
import { listHandoffs } from "@/server/services/handoffs";
import { listTaskDocs } from "@/server/services/task-docs";
import { listDependencies, listSubtasks } from "@/server/services/task-relations";
import type { TaskDTO } from "@/server/services/tasks";
import { listTaskWorkLogs } from "@/server/services/work-logs";
import { LinkedDocs } from "./linked-docs";
import { TaskSecondaryMainClient, TaskTimeDetailsClient, type TaskMember } from "./task-detail";

export async function TaskSecondaryMain({
  actor,
  task,
  members,
  editable,
}: {
  actor: Actor;
  task: TaskDTO;
  members: TaskMember[];
  editable: boolean;
}) {
  const [subtasks, dependencies, comments, handoffs, followUps, closures, activity] = await Promise.all([
    listSubtasks(actor, task.id),
    listDependencies(actor, task.id),
    listComments(actor, task.id),
    listHandoffs(actor, task.id),
    listTaskFollowUps(actor, task.id),
    listTaskClosures(actor, task.id),
    taskActivity(actor, task.id),
  ]);
  return (
    <TaskSecondaryMainClient
      task={task}
      members={members}
      editable={editable}
      subtasks={subtasks}
      dependencies={dependencies}
      comments={comments}
      handoffs={handoffs}
      followUps={followUps}
      closures={closures}
      activity={activity}
    />
  );
}

export async function TaskSecondaryTime({
  actor,
  taskId,
  taskKey,
  estimateHours,
  editable,
  canManage,
}: {
  actor: Actor;
  taskId: number;
  taskKey: string;
  estimateHours: number | null;
  editable: boolean;
  canManage: boolean;
}) {
  const workLogs = await listTaskWorkLogs(actor, taskId);
  return (
    <TaskTimeDetailsClient
      taskKey={taskKey}
      estimateHours={estimateHours}
      editable={editable}
      canManage={canManage}
      workLogs={workLogs}
    />
  );
}

export async function TaskSecondaryDocs({
  actor,
  taskId,
  taskKey,
  taskTitle,
  projectId,
  editable,
}: {
  actor: Actor;
  taskId: number;
  taskKey: string;
  taskTitle: string;
  projectId: number;
  editable: boolean;
}) {
  const linkedDocs = await listTaskDocs(actor, taskId);
  return <LinkedDocs taskKey={taskKey} taskTitle={taskTitle} projectId={projectId} docs={linkedDocs} editable={editable} />;
}

export function TaskSecondaryMainSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="space-y-3">
        <Skeleton className="h-9 w-80 rounded-lg" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function TaskSecondaryTimeSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-16 w-full rounded-lg" />
    </div>
  );
}

export function TaskSecondaryDocsSkeleton() {
  return <Skeleton className="h-24 w-full rounded-xl" />;
}
