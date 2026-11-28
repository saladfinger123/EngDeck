CREATE TABLE IF NOT EXISTS "disciplines" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" varchar(32) NOT NULL,
	"name" varchar(80) NOT NULL,
	"name_en" varchar(80),
	"description" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "disciplines_code_uq" ON "disciplines" USING btree ("code");
--> statement-breakpoint
ALTER TABLE "departments" ADD COLUMN IF NOT EXISTS "has_doc_space" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "departments" SET "has_doc_space" = true WHERE "code" IS NOT NULL;
--> statement-breakpoint
INSERT INTO "disciplines" ("code", "name", "name_en", "description", "sort_order", "is_system", "is_active")
VALUES
	('general', '综合/管理', 'General', '跨专业综合管理、项目统筹与通用工程规范', 0, true, true),
	('process', '工艺', 'Process', '工艺流程、PFD/P&ID、物料平衡与工艺设计规范', 10, true, true),
	('piping', '管道', 'Piping', '管道布置、配管规格、应力分析与材料等级', 20, true, true),
	('mechanical', '机械', 'Mechanical', '动静设备、压力容器、机泵与机械包技术资料', 30, true, true),
	('electrical', '电气', 'Electrical', '供配电、单线图、电缆选型、防雷接地与电气规范', 40, true, true),
	('instrument', '仪控', 'Instrument', '仪表选型、DCS/SIS 控制逻辑、IO 清单与自控标准', 50, true, true),
	('hvac', '暖通', 'HVAC', '暖通空调、通风防排烟、热负荷计算与设备包', 60, true, true),
	('civil_steel', '土建钢结构', 'Civil & Steel', '土建基础、管廊钢结构、建构筑物与结构规范', 70, true, true),
	('procurement', '采购商务', 'Procurement', '采购包策略、商务合同、供应商评估与索赔变更经验', 80, true, true)
ON CONFLICT ("code") DO NOTHING;
