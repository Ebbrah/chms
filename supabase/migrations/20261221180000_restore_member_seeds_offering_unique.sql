-- Restore UNIQUE (org_id, offering_number) after paper registration made
-- offering_number nullable. A partial unique index cannot be used by
-- INSERT ... ON CONFLICT (org_id, offering_number), which is what Excel
-- seed upsert and approve-registration sync use.

UPDATE public.member_seeds
SET offering_number = NULL
WHERE offering_number IS NOT NULL
  AND btrim(offering_number) = '';

DROP INDEX IF EXISTS public.idx_member_seeds_org_offering_number_uniq;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'member_seeds_org_id_offering_number_key'
  ) THEN
    ALTER TABLE public.member_seeds
      ADD CONSTRAINT member_seeds_org_id_offering_number_key
      UNIQUE (org_id, offering_number);
  END IF;
END $$;
