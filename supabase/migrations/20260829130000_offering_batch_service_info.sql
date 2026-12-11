-- Add service-info columns when the prior attendance migration was applied with the old schema.

ALTER TABLE public.offering_week_batches
ADD COLUMN IF NOT EXISTS service_leader text,
ADD COLUMN IF NOT EXISTS preacher text,
ADD COLUMN IF NOT EXISTS adults_attendance_count integer,
ADD COLUMN IF NOT EXISTS children_attendance_count integer;

-- Migrate gender-based counts into adult/child totals when present.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'offering_week_batches'
      AND column_name = 'men_attendance_count'
  ) THEN
    UPDATE public.offering_week_batches
    SET adults_attendance_count = COALESCE(
      adults_attendance_count,
      COALESCE(men_attendance_count, 0) + COALESCE(women_attendance_count, 0)
    )
    WHERE adults_attendance_count IS NULL
      AND (men_attendance_count IS NOT NULL OR women_attendance_count IS NOT NULL);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'offering_week_batches'
      AND column_name = 'sunday_school_children_count'
  ) THEN
    UPDATE public.offering_week_batches
    SET children_attendance_count = COALESCE(
      children_attendance_count,
      sunday_school_children_count
    )
    WHERE children_attendance_count IS NULL
      AND sunday_school_children_count IS NOT NULL;
  END IF;
END $$;

ALTER TABLE public.offering_week_batches DROP CONSTRAINT IF EXISTS offering_week_batches_adults_attendance_nonneg;

ALTER TABLE public.offering_week_batches
ADD CONSTRAINT offering_week_batches_adults_attendance_nonneg CHECK (
  adults_attendance_count IS NULL
  OR adults_attendance_count >= 0
);

ALTER TABLE public.offering_week_batches DROP CONSTRAINT IF EXISTS offering_week_batches_children_attendance_nonneg;

ALTER TABLE public.offering_week_batches
ADD CONSTRAINT offering_week_batches_children_attendance_nonneg CHECK (
  children_attendance_count IS NULL
  OR children_attendance_count >= 0
);

COMMENT ON COLUMN public.offering_week_batches.service_leader IS 'Worship leader (Kiongozi wa Ibada) for this batch (slots 1–2).';
COMMENT ON COLUMN public.offering_week_batches.preacher IS 'Preacher (Mhubiri) for this batch (slots 1–2).';
COMMENT ON COLUMN public.offering_week_batches.adults_attendance_count IS 'Adult attendance (Mahudhurio watu wazima) for this batch (slots 1–2).';
COMMENT ON COLUMN public.offering_week_batches.children_attendance_count IS 'Children attendance (Mahudhurio watoto) for this batch (slots 1–2).';
