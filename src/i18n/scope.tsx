import type { ReactNode } from "react";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { getMessages } from "next-intl/server";

type Messages = Awaited<ReturnType<typeof getMessages>>;
export type MessageNamespace = keyof Messages & string;

export const ROOT_NAMESPACES = ["common", "errors", "auth", "topbar"] as const satisfies readonly MessageNamespace[];

export const APP_SHARED_NAMESPACES = [
  "common",
  "nav",
  "topbar",
  "dashboard",
  "status",
  "type",
  "priority",
  "tasks",
  "comments",
  "activity",
  "projects",
  "views",
  "board",
  "timeline",
  "calendar",
  "milestones",
  "workLogs",
  "labels",
  "relations",
  "customFields",
  "errors",
  "editor",
  "docs",
  "handoffs",
  "reports",
  "feed",
  "inbox",
  "search",
  "attachments",
  "externalParties",
] as const satisfies readonly MessageNamespace[];

/** Picks a subset of top-level message namespaces for a client provider boundary. */
export function pickMessages(
  all: AbstractIntlMessages,
  namespaces: readonly string[],
): AbstractIntlMessages {
  const picked: AbstractIntlMessages = {};
  for (const ns of namespaces) {
    if (Object.prototype.hasOwnProperty.call(all, ns)) {
      picked[ns] = all[ns];
    }
  }
  return picked;
}

/** Provides only the requested message namespaces to descendant Client Components. */
export async function IntlScope({
  namespaces,
  children,
}: {
  namespaces: readonly MessageNamespace[];
  children: ReactNode;
}) {
  const messages = await getMessages();
  return <NextIntlClientProvider messages={pickMessages(messages, namespaces)}>{children}</NextIntlClientProvider>;
}
