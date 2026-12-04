-- =============================================================================
-- Migration: Compound designs, phase 1 (templates that combine painted pet pictures with chosen words)
-- Date: 2026-12-04 · Safe to re-run. Rollback at the bottom.
--
--   compound_templates           one row per template (Mugshot, Wanted poster, ...); status draft | live | retired
--   compound_template_versions   the template's layout as JSON; a new row each time it is saved (never edited)
--   compound_choice_lists        admin-written choices customers pick from (charges, rewards), shared by templates
--   image_catalog.compound       a catalogue design made from a template (NULL for every ordinary design)
--   order_items.render_spec      what was bought on a compound order line (NULL on every other line)
-- Nothing reaches customers until "Customers can make compound designs" is switched on in
-- Admin > Compound designs (setting compound_designs_enabled) and a template is live.
-- Depends only on image_catalog and order_items. Service role only (RLS on, no public policies).
-- =============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.compound_templates (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key                text NOT NULL UNIQUE CHECK (key ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  name               text NOT NULL,
  status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'live', 'retired')),
  current_version_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.compound_template_versions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.compound_templates(id) ON DELETE CASCADE,
  version     integer NOT NULL CHECK (version >= 1),
  definition  jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  notes       text,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, version)
);
CREATE INDEX IF NOT EXISTS compound_template_versions_template_idx ON public.compound_template_versions (template_id, version DESC);

ALTER TABLE public.compound_templates DROP CONSTRAINT IF EXISTS compound_templates_current_version_fkey;
ALTER TABLE public.compound_templates ADD CONSTRAINT compound_templates_current_version_fkey
  FOREIGN KEY (current_version_id) REFERENCES public.compound_template_versions(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.compound_choice_lists (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key        text NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  label      text NOT NULL,
  options    jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(options) = 'array'),
  max_length integer NOT NULL DEFAULT 20 CHECK (max_length BETWEEN 1 AND 60),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.image_catalog ADD COLUMN IF NOT EXISTS compound jsonb;
COMMENT ON COLUMN public.image_catalog.compound IS
  'Compound design (lib/compound/types.ts DesignCompound): template, slot pictures, per-design nudges, example values, baked renders. NULL = ordinary design.';
CREATE INDEX IF NOT EXISTS image_catalog_compound_template_idx
  ON public.image_catalog ((compound->>'templateId')) WHERE compound IS NOT NULL;

ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS render_spec jsonb;
COMMENT ON COLUMN public.order_items.render_spec IS
  'Compound designs only: the render spec (lib/compound/types.ts RenderSpec) copied when the order line was created.';

ALTER TABLE public.compound_templates         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compound_template_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compound_choice_lists      ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.compound_templates, public.compound_template_versions, public.compound_choice_lists TO service_role;

INSERT INTO public.compound_choice_lists (key, label, options, max_length) VALUES
  ('charges', 'Charges', '["SNACK THIEF", "SOFA HOG", "SOCK BANDIT"]'::jsonb, 14),
  ('rewards', 'Rewards', '["ONE BISCUIT", "TWO BISCUITS", "$5 & A BELLY RUB", "NO QUESTIONS ASKED"]'::jsonb, 20)
ON CONFLICT (key) DO NOTHING;

COMMIT;

-- Check afterwards:
--   SELECT key, label, options FROM public.compound_choice_lists;
--   SELECT column_name FROM information_schema.columns WHERE table_name IN ('image_catalog', 'order_items') AND column_name IN ('compound', 'render_spec');

-- Rollback (run manually; removes every template, choice list and compound design setting):
-- ALTER TABLE public.order_items DROP COLUMN IF EXISTS render_spec;
-- DROP INDEX IF EXISTS public.image_catalog_compound_template_idx;
-- ALTER TABLE public.image_catalog DROP COLUMN IF EXISTS compound;
-- DROP TABLE IF EXISTS public.compound_choice_lists;
-- ALTER TABLE public.compound_templates DROP CONSTRAINT IF EXISTS compound_templates_current_version_fkey;
-- DROP TABLE IF EXISTS public.compound_template_versions;
-- DROP TABLE IF EXISTS public.compound_templates;
