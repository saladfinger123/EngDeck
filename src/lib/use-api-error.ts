"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { toast } from "sonner";
import { ApiClientError } from "./api-client";

export function useApiError() {
  const t = useTranslations("errors");
  const message = useCallback(
    (err: unknown) => {
      if (err instanceof ApiClientError) {
        if (err.code === "network") return t("network");
        if (err.code === "forbidden") return t("forbidden");
        if (err.code === "not_found") return t("notFound");
        if (err.code === "conflict") return t("conflict");
        if (err.code === "validation_failed") return t("validation");
      }
      return t("generic");
    },
    [t],
  );
  const show = useCallback((err: unknown) => toast.error(message(err)), [message]);
  return { message, show };
}
