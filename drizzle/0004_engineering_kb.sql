ALTER TABLE "departments" ADD COLUMN IF NOT EXISTS "code" varchar(32);--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN IF NOT EXISTS "doc_no" varchar(80);--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN IF NOT EXISTS "doc_type" varchar(32);--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN IF NOT EXISTS "discipline" varchar(32);--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN IF NOT EXISTS "revision" varchar(24);--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN IF NOT EXISTS "doc_status" varchar(24) DEFAULT 'effective' NOT NULL;--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN IF NOT EXISTS "superseded_by_doc_id" integer;--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN IF NOT EXISTS "source_party" varchar(120);--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN IF NOT EXISTS "effective_date" date;--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN IF NOT EXISTS "pinned_for_ai" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN IF NOT EXISTS "ai_policy" varchar(24) DEFAULT 'editable' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'docs_superseded_by_doc_id_docs_id_fk'
  ) THEN
    ALTER TABLE "docs"
      ADD CONSTRAINT "docs_superseded_by_doc_id_docs_id_fk"
      FOREIGN KEY ("superseded_by_doc_id") REFERENCES "public"."docs"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "docs_project_type_status_idx" ON "docs" USING btree ("project_id","doc_type","doc_status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "docs_pinned_ai_idx" ON "docs" USING btree ("pinned_for_ai","doc_status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "docs_doc_no_idx" ON "docs" USING btree ("doc_no");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "doc_revisions" (
	"id" serial PRIMARY KEY NOT NULL,
	"doc_id" integer NOT NULL,
	"version_no" integer NOT NULL,
	"title" varchar(300) NOT NULL,
	"content" jsonb,
	"content_text" text,
	"revision" varchar(24),
	"doc_status" varchar(24),
	"change_note" varchar(300),
	"author_id" integer,
	"via_agent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'doc_revisions_doc_id_docs_id_fk'
  ) THEN
    ALTER TABLE "doc_revisions"
      ADD CONSTRAINT "doc_revisions_doc_id_docs_id_fk"
      FOREIGN KEY ("doc_id") REFERENCES "public"."docs"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'doc_revisions_author_id_users_id_fk'
  ) THEN
    ALTER TABLE "doc_revisions"
      ADD CONSTRAINT "doc_revisions_author_id_users_id_fk"
      FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "doc_revisions_doc_version_idx" ON "doc_revisions" USING btree ("doc_id","version_no");--> statement-breakpoint
INSERT INTO "departments" ("name", "description", "code", "sort_order")
SELECT v.name, v.description, v.code, v.sort_order
FROM (VALUES
  ('工艺 Process', '工艺流程、PFD/P&ID、物料平衡与工艺设计规范', 'process', 10),
  ('管道 Piping', '管道布置、配管规格、应力分析与材料等级', 'piping', 20),
  ('机械 Mechanical', '动静设备、压力容器、机泵与机械包技术资料', 'mechanical', 30),
  ('电气 Electrical', '供配电、单线图、电缆选型、防雷接地与电气规范', 'electrical', 40),
  ('仪控 Instrument', '仪表选型、DCS/SIS 控制逻辑、IO 清单与自控标准', 'instrument', 50),
  ('暖通 HVAC', '暖通空调、通风防排烟、热负荷计算与设备包', 'hvac', 60),
  ('土建钢结构 Civil & Steel', '土建基础、管廊钢结构、建构筑物与结构规范', 'civil_steel', 70),
  ('采购商务 Procurement', '采购包策略、商务合同、供应商评估与索赔变更经验', 'procurement', 80)
) AS v(name, description, code, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM "departments" d WHERE d."code" = v.code);
