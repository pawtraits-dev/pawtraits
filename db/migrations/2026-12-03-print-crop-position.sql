-- =============================================================================
-- Migration: Print crop position per design (Admin > Image Catalog > Image Details > Print crop)
-- Date: 2026-12-03 · Safe to re-run. Rollback at the bottom.
--
-- Small and Large (3:4) and Medium (2:3) are cut from one picture, so some sizes lose a strip.
-- These say where that cut sits instead of always the middle:
--   image_catalog.print_crop_x   across: 0 keeps the left edge, 0.5 the middle, 1 keeps the right edge
--   image_catalog.print_crop_y   down:   0 keeps the top edge,  0.5 the middle, 1 keeps the bottom edge
-- NULL means the middle, which is how every print has been made so far: nothing changes until a
-- position is saved. Customised pictures use their design's position (lib/print/print-crop.ts).
-- Depends only on the image_catalog table.
-- =============================================================================
BEGIN;

ALTER TABLE public.image_catalog ADD COLUMN IF NOT EXISTS print_crop_x numeric(4,3);
ALTER TABLE public.image_catalog ADD COLUMN IF NOT EXISTS print_crop_y numeric(4,3);

ALTER TABLE public.image_catalog DROP CONSTRAINT IF EXISTS image_catalog_print_crop_range;
ALTER TABLE public.image_catalog ADD CONSTRAINT image_catalog_print_crop_range CHECK (
  (print_crop_x IS NULL OR (print_crop_x >= 0 AND print_crop_x <= 1))
  AND (print_crop_y IS NULL OR (print_crop_y >= 0 AND print_crop_y <= 1))
);

COMMENT ON COLUMN public.image_catalog.print_crop_x IS
  'Print crop position across the picture when the sides are trimmed: 0 keeps the left edge, 0.5 centre, 1 keeps the right edge. NULL = centre.';
COMMENT ON COLUMN public.image_catalog.print_crop_y IS
  'Print crop position down the picture when the top and bottom are trimmed: 0 keeps the top edge, 0.5 centre, 1 keeps the bottom edge. NULL = centre.';

COMMIT;

-- Rollback (run manually; forgets every saved position, prints go back to the middle):
-- ALTER TABLE public.image_catalog DROP CONSTRAINT IF EXISTS image_catalog_print_crop_range;
-- ALTER TABLE public.image_catalog DROP COLUMN IF EXISTS print_crop_y;
-- ALTER TABLE public.image_catalog DROP COLUMN IF EXISTS print_crop_x;
