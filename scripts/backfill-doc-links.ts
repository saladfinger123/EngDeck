import "dotenv/config";
import { inArray, isNull } from "drizzle-orm";
import { db, schema } from "../src/db";
import { extractInternalDocIds } from "../src/lib/doc-engineering";

const D = schema.docs;
const DL = schema.docLinks;

async function main() {
  const rows = await db
    .select({ id: D.id, content: D.content, contentText: D.contentText })
    .from(D)
    .where(isNull(D.deletedAt));
  const validIds = new Set(rows.map((r) => r.id));
  let docsWithLinks = 0;
  let edgeCount = 0;

  for (const row of rows) {
    const refs = extractInternalDocIds(row.content as Record<string, unknown> | null, row.contentText, row.id).filter((id) =>
      validIds.has(id),
    );
    await db.delete(DL).where(inArray(DL.fromDocId, [row.id]));
    if (refs.length) {
      await db
        .insert(DL)
        .values(refs.map((toDocId) => ({ fromDocId: row.id, toDocId })))
        .onConflictDoNothing();
      docsWithLinks++;
      edgeCount += refs.length;
    }
  }
  console.log(JSON.stringify({ scannedDocs: rows.length, docsWithLinks, edgeCount }));
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
