DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM task_types
    WHERE project_id IS NULL AND key IN (
      'coordination', 'technical_issue', 'site_issue', 'procurement_vendor',
      'decision', 'meeting_action', 'other'
    )
  ) THEN
    RAISE EXCEPTION 'New task type key already exists; inspect configuration before migration';
  END IF;
  IF EXISTS (
    SELECT 1 FROM custom_field_defs
    WHERE key = 'occurrence_stage'
  ) THEN
    RAISE EXCEPTION 'occurrence_stage already exists; inspect custom fields before migration';
  END IF;
  IF EXISTS (
    SELECT 1 FROM custom_field_defs
    WHERE project_id IS NOT NULL AND key = 'environment'
  ) THEN
    RAISE EXCEPTION 'Project-scoped environment field exists; inspect before migration';
  END IF;
  IF EXISTS (
    SELECT key FROM task_types
    WHERE project_id IS NULL AND is_system = true
      AND key IN ('task', 'feature', 'bug', 'improvement')
    GROUP BY key HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate legacy task type key; inspect configuration before migration';
  END IF;
  IF EXISTS (
    SELECT 1 FROM tasks
    WHERE custom_fields ? 'environment'
      AND COALESCE(custom_fields->>'environment', '') NOT IN ('dev', 'staging', 'prod')
  ) THEN
    RAISE EXCEPTION 'Unknown environment value; inspect task custom fields before migration';
  END IF;
  IF EXISTS (
    SELECT 1 FROM tasks
    WHERE custom_fields ? 'environment' AND custom_fields ? 'occurrence_stage'
  ) THEN
    RAISE EXCEPTION 'Both environment and occurrence_stage are set; inspect task custom fields before migration';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "waiting_since" date;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "next_follow_up_date" date;
--> statement-breakpoint
CREATE INDEX "tasks_next_follow_up_idx" ON "tasks" USING btree ("next_follow_up_date");
--> statement-breakpoint
UPDATE task_statuses SET name = '待确认' WHERE project_id IS NULL AND key = 'in_review' AND is_system = true;
--> statement-breakpoint
UPDATE task_types SET key = 'coordination', name = '协调事项', color = '#6366f1', icon = 'check-square', sort_order = 1 WHERE project_id IS NULL AND key = 'task' AND is_system = true;
--> statement-breakpoint
UPDATE task_types SET key = 'decision', name = '待决策', color = '#8b5cf6', icon = 'sparkles', sort_order = 5 WHERE project_id IS NULL AND key = 'feature' AND is_system = true;
--> statement-breakpoint
UPDATE task_types SET key = 'site_issue', name = '现场问题', color = '#ef4444', icon = 'bug', sort_order = 3 WHERE project_id IS NULL AND key = 'bug' AND is_system = true;
--> statement-breakpoint
UPDATE task_types SET key = 'technical_issue', name = '技术问题', color = '#0ea5e9', icon = 'trending-up', sort_order = 2 WHERE project_id IS NULL AND key = 'improvement' AND is_system = true;
--> statement-breakpoint
INSERT INTO task_types (key, name, color, icon, sort_order, is_system)
SELECT v.key, v.name, v.color, v.icon, v.sort_order, true
FROM (VALUES
  ('coordination', '协调事项', '#6366f1', 'check-square', 1),
  ('technical_issue', '技术问题', '#0ea5e9', 'trending-up', 2),
  ('site_issue', '现场问题', '#ef4444', 'bug', 3),
  ('procurement_vendor', '采购/供应商事项', '#f59e0b', 'package', 4),
  ('decision', '待决策', '#8b5cf6', 'sparkles', 5),
  ('meeting_action', '会议行动项', '#14b8a6', 'check-square', 6),
  ('other', '其他', '#64748b', 'check-square', 7)
) AS v(key, name, color, icon, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM task_types t WHERE t.project_id IS NULL AND t.key = v.key)
  AND EXISTS (SELECT 1 FROM users);
--> statement-breakpoint
UPDATE tasks SET type_id = (SELECT id FROM task_types WHERE project_id IS NULL AND key = 'other' ORDER BY id LIMIT 1)
WHERE type_id IS NOT NULL AND type_id NOT IN (
  SELECT id FROM task_types WHERE project_id IS NULL AND key IN (
    'coordination', 'technical_issue', 'site_issue', 'procurement_vendor',
    'decision', 'meeting_action', 'other'
  )
);
--> statement-breakpoint
DELETE FROM task_types WHERE id NOT IN (
  SELECT id FROM task_types WHERE project_id IS NULL AND key IN (
    'coordination', 'technical_issue', 'site_issue', 'procurement_vendor',
    'decision', 'meeting_action', 'other'
  )
);
--> statement-breakpoint
UPDATE custom_field_defs SET key = 'occurrence_stage', name = '发生环节', type = 'select',
  options = '[{"value":"design","label":"设计"},{"value":"procurement","label":"采购"},{"value":"construction","label":"施工"},{"value":"commissioning","label":"调试"},{"value":"other","label":"其他"}]'::jsonb,
  required = false, sort_order = 1
WHERE project_id IS NULL AND key = 'environment';
--> statement-breakpoint
INSERT INTO custom_field_defs (key, name, type, options, required, sort_order)
SELECT 'occurrence_stage', '发生环节', 'select',
  '[{"value":"design","label":"设计"},{"value":"procurement","label":"采购"},{"value":"construction","label":"施工"},{"value":"commissioning","label":"调试"},{"value":"other","label":"其他"}]'::jsonb,
  false, 1
WHERE NOT EXISTS (SELECT 1 FROM custom_field_defs WHERE project_id IS NULL AND key = 'occurrence_stage')
  AND EXISTS (SELECT 1 FROM users);
--> statement-breakpoint
UPDATE tasks SET custom_fields = (custom_fields - 'environment') || jsonb_build_object(
  'occurrence_stage', CASE custom_fields->>'environment'
    WHEN 'dev' THEN 'design'
    WHEN 'staging' THEN 'commissioning'
    WHEN 'prod' THEN 'construction'
  END
)
WHERE custom_fields ? 'environment';
