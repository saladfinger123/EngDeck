import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { getActor } from "@/server/auth";
import { ApiError } from "@/server/errors";
import { getDoc, recordDocVisit } from "@/server/services/docs";
import { listDocTasks } from "@/server/services/task-docs";
import { DocView } from "./doc-view";

async function load(raw: string) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) notFound();
  try {
    const [doc, tasks] = await Promise.all([getDoc(actor, id), listDocTasks(actor, id)]);
    return { actor, doc, tasks };
  } catch (err) {
    if (err instanceof ApiError && err.code === "not_found") notFound();
    throw err;
  }
}

export async function generateMetadata({ params }: PageProps<"/docs/[id]">) {
  const { id } = await params;
  const actor = await getActor();
  const doc = actor ? await getDoc(actor, Number(id)).catch(() => null) : null;
  return { title: doc?.title ?? "Docs" };
}

export default async function DocPage({ params, searchParams }: PageProps<"/docs/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const { actor, doc, tasks } = await load(id);
  after(() => recordDocVisit(actor, doc.id).catch(() => undefined));
  return <DocView key={`${doc.id}-${doc.updatedAt.toString()}`} doc={doc} tasks={tasks} startEditing={sp.edit === "1" && doc.canEdit} />;
}
