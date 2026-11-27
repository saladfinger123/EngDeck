ALTER TABLE "api_keys" ADD COLUMN "access_mode" varchar(20) DEFAULT 'full' NOT NULL;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "allowed_project_ids" integer[];
