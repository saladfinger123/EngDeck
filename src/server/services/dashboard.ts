import "server-only";
import type { Actor } from "../auth";
import { recentActivity } from "./activity";
import { getFollowUpAndWaitingQueues } from "./follow-up-queues";
import { listProjects } from "./projects";
import { myReviewQueue, myTaskCounts, myUpcomingTasks } from "./tasks";

export async function getDashboard(actor: Actor) {
  const [counts, upcoming, reviewQueue, followUps, projects, activity] = await Promise.all([
    myTaskCounts(actor),
    myUpcomingTasks(actor, 8),
    myReviewQueue(actor, 5),
    getFollowUpAndWaitingQueues(actor, 8),
    listProjects(actor, { status: "active", sort: "recent", limit: 6 }),
    recentActivity(actor, 12),
  ]);
  return {
    counts: {
      ...counts,
      followUpDue: followUps.followUpDueCount,
      waiting: followUps.waitingCount,
    },
    upcoming,
    reviewQueue,
    followUpQueue: followUps.followUpQueue,
    waitingQueue: followUps.waitingQueue,
    recentProjects: projects,
    activity,
  };
}

export type DashboardDTO = Awaited<ReturnType<typeof getDashboard>>;
