CREATE TYPE "public"."closure_category" AS ENUM('done', 'cancelled');--> statement-breakpoint
CREATE TABLE "task_closures" (
	"id" serial PRIMARY KEY NOT NULL,
	"task_id" integer NOT NULL,
	"actor_id" integer,
	"category" "closure_category" NOT NULL,
	"result" text NOT NULL,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"via_agent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "task_follow_ups" (
	"id" serial PRIMARY KEY NOT NULL,
	"task_id" integer NOT NULL,
	"author_id" integer,
	"summary" varchar(500) NOT NULL,
	"detail" text,
	"via_agent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "next_action" varchar(500);--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "waiting_on" varchar(200);--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "completion_criteria" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "latest_progress_summary" varchar(500);--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "latest_progress_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task_closures" ADD CONSTRAINT "task_closures_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_closures" ADD CONSTRAINT "task_closures_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_follow_ups" ADD CONSTRAINT "task_follow_ups_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_follow_ups" ADD CONSTRAINT "task_follow_ups_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_closures_task_created_idx" ON "task_closures" USING btree ("task_id","created_at","id");--> statement-breakpoint
CREATE INDEX "task_follow_ups_task_created_idx" ON "task_follow_ups" USING btree ("task_id","created_at","id");