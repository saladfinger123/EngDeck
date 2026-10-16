import { destroySession } from "@/server/auth";
import { noContent, route } from "@/server/http";

export const POST = route(async () => {
  await destroySession();
  return noContent();
});
