"use client";

import { useTranslations } from "next-intl";
import { FolderPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProjectFormDialog } from "@/components/project-form-dialog";

export function DashboardActions() {
  const t = useTranslations();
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
    </div>
  );
}
