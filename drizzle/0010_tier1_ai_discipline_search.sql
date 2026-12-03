CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN "idempotency_key" varchar(128);--> statement-breakpoint
ALTER TABLE "task_follow_ups" ADD COLUMN "idempotency_key" varchar(128);--> statement-breakpoint
ALTER TABLE "task_follow_ups" ADD COLUMN "source_ref" jsonb;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "discipline" varchar(32);--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "idempotency_key" varchar(128);--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "source_ref" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "docs_scope_idem_uq" ON "docs" USING btree ("scope",COALESCE("project_id", 0),COALESCE("department_id", 0),"idempotency_key") WHERE "docs"."idempotency_key" is not null and "docs"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "docs_title_trgm_idx" ON "docs" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "docs_content_text_trgm_idx" ON "docs" USING gin ("content_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "docs_doc_no_trgm_idx" ON "docs" USING gin ("doc_no" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "task_follow_ups_task_idem_uq" ON "task_follow_ups" USING btree ("task_id","idempotency_key") WHERE "task_follow_ups"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "task_follow_ups_summary_trgm_idx" ON "task_follow_ups" USING gin ("summary" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "task_follow_ups_detail_trgm_idx" ON "task_follow_ups" USING gin ("detail" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "tasks_discipline_idx" ON "tasks" USING btree ("discipline");--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_project_idem_uq" ON "tasks" USING btree ("project_id","idempotency_key") WHERE "tasks"."idempotency_key" is not null and "tasks"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "tasks_title_trgm_idx" ON "tasks" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "tasks_description_trgm_idx" ON "tasks" USING gin ("description" gin_trgm_ops);