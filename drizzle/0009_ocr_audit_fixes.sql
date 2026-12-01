ALTER TABLE "attachments" ADD CONSTRAINT "attachments_doc_id_docs_id_fk" FOREIGN KEY ("doc_id") REFERENCES "public"."docs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "handoffs_task_round_uq" ON "handoffs" USING btree ("task_id","round");--> statement-breakpoint
CREATE UNIQUE INDEX "handoffs_task_pending_uq" ON "handoffs" USING btree ("task_id") WHERE "status" = 'pending';
