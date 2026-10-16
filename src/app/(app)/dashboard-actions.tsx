"use client";

import { useTranslations } from "next-intl";
import { FolderPlus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNewTask } from "@/components/new-task-dialog";
import { ProjectFormDialog } from "@/components/project-form-dialog";

export function DashboardActions() {
  const t = useTranslations();
  const openNewTask = useNewTask();
  return (
    <div className="flex gap-2">
      <ProjectFormDialog
        trigger={
          <Button variant="outline">
            <FolderPlus />
            {t("dashboard.createProject")}
          </Button>
        }
      />
      <Button onClick={() => openNewTask()}>
        <Plus />
        {t("topbar.newTask")}
      </Button>
    </div>
  );
}
