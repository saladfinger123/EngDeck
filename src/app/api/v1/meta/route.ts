import { ok, route } from "@/server/http";
import { getTaskMeta } from "@/server/services/meta";

export const GET = route(async () => ok(await getTaskMeta()));
