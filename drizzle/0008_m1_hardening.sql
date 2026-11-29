DROP INDEX "doc_revisions_doc_version_idx";--> statement-breakpoint
ALTER TABLE "api_keys" ALTER COLUMN "access_mode" SET DEFAULT 'standard';--> statement-breakpoint
CREATE INDEX "handoffs_to_user_idx" ON "handoffs" USING btree ("to_user_id");--> statement-breakpoint
CREATE INDEX "work_logs_project_date_idx" ON "work_logs" USING btree ("project_id","work_date");--> statement-breakpoint
CREATE UNIQUE INDEX "doc_revisions_doc_version_idx" ON "doc_revisions" USING btree ("doc_id","version_no");--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_access_mode_check" CHECK ("api_keys"."access_mode" IN ('read_only', 'standard', 'full'));