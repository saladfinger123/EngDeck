import "server-only";
import type { Actor } from "../auth";
import { recentActivity } from "./activity";
import { listProjects } from "./projects";
import { myReviewQueue, myTaskCounts, myUpcomingTasks } from "./tasks";

export async function getDashboard(actor: Actor) {
  const [counts, upcoming, reviewQueue, projects, activity] = await Promise.all([
    myTaskCounts(actor),
    myUpcomingTasks(actor, 8),
    myReviewQueue(actor, 5),
    listProjects(actor, { status: "active", sort: "recent", limit: 6 }),
    recentActivity(actor, 12),
  ]);
  return { counts, upcoming, reviewQueue, recentProjects: projects, activity };
}

export type DashboardDTO = Awaited<ReturnType<typeof getDashboard>>;
