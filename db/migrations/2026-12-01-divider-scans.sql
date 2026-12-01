-- =============================================================================
-- Breed divider card QR scans
-- One row per scan of the QR code on a breed divider card (print bins).
-- Written by the public route GET /d/[breed]; read by the admin QR report.
-- Re-runnable. Until this is run the site works as before and no card scans are counted.
-- =============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.divider_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  breed_id uuid REFERENCES public.breeds(id) ON DELETE SET NULL,
  animal_type text,
  visitor_id text,                                 -- first-party cookie pt_vid
  is_bot boolean NOT NULL DEFAULT false,           -- link previewers / crawlers
  is_repeat boolean NOT NULL DEFAULT false,        -- same visitor + breed within 30 min
  ip_hash text,                                    -- SHA-256 of IP + salt, never the raw IP
  user_agent text,
  referer text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS divider_scans_created_idx       ON public.divider_scans (created_at);
CREATE INDEX IF NOT EXISTS divider_scans_breed_created_idx ON public.divider_scans (breed_id, created_at);

-- RLS: API routes use the service role (bypasses RLS); admins can read
ALTER TABLE public.divider_scans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS divider_scans_admin_select ON public.divider_scans;
CREATE POLICY divider_scans_admin_select ON public.divider_scans
  FOR SELECT USING (EXISTS (SELECT 1 FROM public.user_profiles
                            WHERE user_id = auth.uid() AND user_type = 'admin'));

GRANT ALL ON public.divider_scans TO service_role;

COMMIT;

-- =============================================================================
-- ROLLBACK (run manually if needed)
-- =============================================================================
-- BEGIN;
-- DROP TABLE IF EXISTS public.divider_scans;
-- COMMIT;
