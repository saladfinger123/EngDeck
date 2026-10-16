"use client";

import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNewTask } from "@/components/new-task-dialog";

export function NewTaskButton({ projectId }: { projectId?: number }) {
  const t = useTranslations("topbar");
  const open = useNewTask();
  return (
    <Button onClick={() => open({ projectId })}>
      <Plus />
      {t("newTask")}
    </Button>
  );
}
