CREATE TABLE IF NOT EXISTS print_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  areas_order text[] NOT NULL,
  selected_areas text[] NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (created_by, name)
);

ALTER TABLE print_templates ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON print_templates TO authenticated;

DROP POLICY IF EXISTS "print_templates_select_own" ON print_templates;
CREATE POLICY "print_templates_select_own"
  ON print_templates FOR SELECT TO authenticated USING (auth.uid() = created_by);
DROP POLICY IF EXISTS "print_templates_insert_own" ON print_templates;
CREATE POLICY "print_templates_insert_own"
  ON print_templates FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
DROP POLICY IF EXISTS "print_templates_update_own" ON print_templates;
CREATE POLICY "print_templates_update_own"
  ON print_templates FOR UPDATE TO authenticated USING (auth.uid() = created_by) WITH CHECK (auth.uid() = created_by);
DROP POLICY IF EXISTS "print_templates_delete_own" ON print_templates;
CREATE POLICY "print_templates_delete_own"
  ON print_templates FOR DELETE TO authenticated USING (auth.uid() = created_by);
