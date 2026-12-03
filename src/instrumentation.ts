export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.SKIP_BOOTSTRAP === "true") return;
  const { bootstrap } = await import("./db/bootstrap");
  await bootstrap();
  const { startWebhookWorker } = await import("./server/webhooks/dispatch");
  startWebhookWorker();
  const { startDailyDigestWorker } = await import("./server/webhooks/daily-digest");
  startDailyDigestWorker();
  const { startRecurringTasksWorker } = await import("./server/webhooks/recurring-tasks");
  startRecurringTasksWorker();
}
