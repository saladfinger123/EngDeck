import { ok, route } from "@/server/http";
import { getMeta } from "@/server/services/meta";

export const GET = route(async () => ok(await getMeta()));
