import { getLocale } from "next-intl/server";
import { requireAdmin } from "@/server/auth";
import { route } from "@/server/http";
import { buildImportTemplate } from "@/server/services/user-import";

export const GET = route(async (req) => {
  await requireAdmin();
  const locale = req.nextUrl.searchParams.get("locale") ?? (await getLocale());
  const body = await buildImportTemplate(locale);
  const name = locale.startsWith("zh") ? "用户导入模板.xlsx" : "user-import-template.xlsx";
  return new Response(new Uint8Array(body), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="user-import-template.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
});
