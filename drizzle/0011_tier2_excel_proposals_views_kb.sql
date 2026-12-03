CREATE TABLE "ai_proposals" (
	"id" serial PRIMARY KEY NOT NULL,
	"batch_id" varchar(64) NOT NULL,
	"batch_title" varchar(200),
	"seq" integer DEFAULT 0 NOT NULL,
	"temp_id" varchar(64),
	"project_id" integer,
	"proposer_user_id" integer,
	"operation" varchar(32) NOT NULL,
	"target_ref" varchar(120),
	"title" varchar(300) NOT NULL,
	"payload" jsonb NOT NULL,
	"diff_preview" jsonb,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"review_note" text,
	"reviewed_by_id" integer,
	"reviewed_at" timestamp with time zone,
	"result_ref" varchar(120),
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "external_parties" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer,
	"name" varchar(120) NOT NULL,
	"short_code" varchar(40),
	"company" varchar(160),
	"discipline" varchar(32),
	"contact_name" varchar(120),
	"email" varchar(255),
	"phone" varchar(40),
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_views" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer,
	"owner_id" integer NOT NULL,
	"name" varchar(120) NOT NULL,
	"is_shared" boolean DEFAULT false NOT NULL,
	"view_type" varchar(20) DEFAULT 'list' NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "waiting_warn_days" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "waiting_escalate_days" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "external_party_id" integer;--> statement-breakpoint
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_proposer_user_id_users_id_fk" FOREIGN KEY ("proposer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_proposals" ADD CONSTRAINT "ai_proposals_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_parties" ADD CONSTRAINT "external_parties_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_views" ADD CONSTRAINT "saved_views_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_views" ADD CONSTRAINT "saved_views_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_proposals_batch_idx" ON "ai_proposals" USING btree ("batch_id","seq");--> statement-breakpoint
CREATE INDEX "ai_proposals_project_status_idx" ON "ai_proposals" USING btree ("project_id","status");--> statement-breakpoint
CREATE INDEX "ai_proposals_status_idx" ON "ai_proposals" USING btree ("status");--> statement-breakpoint
CREATE INDEX "external_parties_project_idx" ON "external_parties" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "saved_views_project_idx" ON "saved_views" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "saved_views_owner_idx" ON "saved_views" USING btree ("owner_id");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_external_party_id_external_parties_id_fk" FOREIGN KEY ("external_party_id") REFERENCES "public"."external_parties"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tasks_external_party_idx" ON "tasks" USING btree ("external_party_id");