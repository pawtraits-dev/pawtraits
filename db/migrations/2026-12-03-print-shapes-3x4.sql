-- =============================================================================
-- Migration: 3:4 and 4:3 pictures as allowed design shapes
-- Date: 2026-12-03 · Safe to re-run. Rollback at the bottom.
--
-- Until now every design picture had to be 1:1, 2:3, 3:2 or 2:1. A 3:4 picture prints Small and
-- Large whole and Medium / Extra large trimmed at the sides (4:3: trimmed top and bottom).
--   formats_aspect_ratio_allowed   now also allows '3:4' and '4:3' (still NOT VALID: old rows are not checked)
--   formats                        adds "Portrait 3:4" and "Landscape 4:3", each only when no active format of
--                                  that shape exists yet. Rename them in Admin > Formats if you like.
-- Replaces the constraint from db/migrations/2026-09-30-print-crops.sql; runs fine whether or not that was run.
-- =============================================================================
BEGIN;

ALTER TABLE public.formats DROP CONSTRAINT IF EXISTS formats_aspect_ratio_allowed;
ALTER TABLE public.formats ADD CONSTRAINT formats_aspect_ratio_allowed
  CHECK (aspect_ratio IN ('1:1', '2:3', '3:2', '3:4', '4:3', '2:1') OR is_active = false) NOT VALID;

INSERT INTO public.formats (name, slug, description, aspect_ratio, use_case, midjourney_parameters, is_active, sort_order, display_order)
SELECT 'Portrait 3:4', 'portrait-3x4',
       'Portrait 3:4 picture. Small and Large print the whole picture; Medium and Extra large are trimmed at the sides.',
       '3:4',
       COALESCE((SELECT use_case FROM public.formats WHERE aspect_ratio = '2:3' ORDER BY (is_active IS NOT FALSE) DESC, sort_order LIMIT 1), 'print'),
       '--ar 3:4 --style raw --v 6', true,
       COALESCE((SELECT max(sort_order) FROM public.formats), 0) + 1,
       COALESCE((SELECT max(display_order) FROM public.formats), 0) + 1
WHERE NOT EXISTS (SELECT 1 FROM public.formats WHERE aspect_ratio = '3:4' AND is_active IS NOT FALSE)
ON CONFLICT DO NOTHING;

INSERT INTO public.formats (name, slug, description, aspect_ratio, use_case, midjourney_parameters, is_active, sort_order, display_order)
SELECT 'Landscape 4:3', 'landscape-4x3',
       'Landscape 4:3 picture. Small and Large print the whole picture; Medium and Extra large are trimmed top and bottom.',
       '4:3',
       COALESCE((SELECT use_case FROM public.formats WHERE aspect_ratio = '3:2' ORDER BY (is_active IS NOT FALSE) DESC, sort_order LIMIT 1), 'print'),
       '--ar 4:3 --style raw --v 6', true,
       COALESCE((SELECT max(sort_order) FROM public.formats), 0) + 1,
       COALESCE((SELECT max(display_order) FROM public.formats), 0) + 1
WHERE NOT EXISTS (SELECT 1 FROM public.formats WHERE aspect_ratio = '4:3' AND is_active IS NOT FALSE)
ON CONFLICT DO NOTHING;

COMMIT;

-- Check afterwards:
--   SELECT name, slug, aspect_ratio, is_active FROM public.formats WHERE aspect_ratio IN ('3:4', '4:3');

-- Rollback (run manually; only removes the two rows if no design uses them):
-- DELETE FROM public.formats f WHERE f.slug IN ('portrait-3x4', 'landscape-4x3')
--   AND NOT EXISTS (SELECT 1 FROM public.image_catalog c WHERE c.format_id = f.id);
-- ALTER TABLE public.formats DROP CONSTRAINT IF EXISTS formats_aspect_ratio_allowed;
-- ALTER TABLE public.formats ADD CONSTRAINT formats_aspect_ratio_allowed
--   CHECK (aspect_ratio IN ('1:1', '2:3', '3:2', '2:1') OR is_active = false) NOT VALID;
