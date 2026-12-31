-- Reusable pool of unused offering numbers (gaps below the last issued number).
-- Admins upload the list; approval assigns the smallest eligible pool number before incrementing.

CREATE OR REPLACE FUNCTION public.offering_number_digit_value(_raw text)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT NULLIF(regexp_replace(btrim(COALESCE(_raw, '')), '[^0-9]', '', 'g'), '')::bigint;
$$;

CREATE TABLE IF NOT EXISTS public.free_offering_numbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  offering_number text NOT NULL,
  number_value bigint NOT NULL,
  consumed_at timestamptz,
  consumed_member_id uuid REFERENCES public.members (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, number_value),
  CONSTRAINT free_offering_numbers_positive CHECK (number_value > 0)
);

CREATE INDEX IF NOT EXISTS idx_free_offering_numbers_org_available
  ON public.free_offering_numbers (org_id, number_value)
  WHERE consumed_at IS NULL;

ALTER TABLE public.free_offering_numbers ENABLE ROW LEVEL SECURITY;

CREATE POLICY free_offering_numbers_select_admin ON public.free_offering_numbers FOR
SELECT
  USING (org_id = public.current_org_id() AND public.user_is_admin());

CREATE POLICY free_offering_numbers_write_admin ON public.free_offering_numbers FOR ALL
USING (org_id = public.current_org_id() AND public.user_is_admin())
WITH CHECK (org_id = public.current_org_id() AND public.user_is_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.free_offering_numbers TO authenticated;

COMMENT ON TABLE public.free_offering_numbers IS
  'Admin-uploaded unused offering numbers. Assigned to new members before incrementing past the last used number.';

CREATE OR REPLACE FUNCTION public.next_offering_number_for_org(_org_id uuid)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  max_num bigint := 0;
  pad_len int := 0;
  r record;
  digits text;
  n bigint;
  pool_id uuid;
  pool_num text;
BEGIN
  -- Last used number from live members and uploaded seeds.
  FOR r IN
    SELECT offering_number
    FROM (
      SELECT offering_number
      FROM public.members
      WHERE org_id = _org_id
        AND offering_number IS NOT NULL
        AND btrim(offering_number) <> ''
      UNION ALL
      SELECT offering_number
      FROM public.member_seeds
      WHERE org_id = _org_id
        AND offering_number IS NOT NULL
        AND btrim(offering_number) <> ''
    ) AS all_numbers
  LOOP
    digits := regexp_replace(btrim(r.offering_number), '[^0-9]', '', 'g');
    IF digits = '' THEN
      CONTINUE;
    END IF;
    n := digits::bigint;
    IF n > max_num THEN
      max_num := n;
      pad_len := length(digits);
    END IF;
  END LOOP;

  -- Prefer the smallest uploaded free number that is still unused and at or below the last issued number.
  IF max_num > 0 THEN
    SELECT f.id, f.offering_number
    INTO pool_id, pool_num
    FROM public.free_offering_numbers f
    WHERE f.org_id = _org_id
      AND f.consumed_at IS NULL
      AND f.number_value BETWEEN 1 AND max_num
      AND NOT EXISTS (
        SELECT 1
        FROM public.members m
        WHERE m.org_id = _org_id
          AND public.offering_number_digit_value(m.offering_number) = f.number_value
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.member_seeds s
        WHERE s.org_id = _org_id
          AND public.offering_number_digit_value(s.offering_number) = f.number_value
      )
    ORDER BY f.number_value
    LIMIT 1
    FOR UPDATE SKIP LOCKED;

    IF pool_id IS NOT NULL THEN
      UPDATE public.free_offering_numbers
      SET consumed_at = now(),
          updated_at = now()
      WHERE id = pool_id;
      RETURN pool_num;
    END IF;
  END IF;

  IF max_num = 0 THEN
    RETURN '1';
  END IF;

  UPDATE public.free_offering_numbers
  SET consumed_at = now(),
      updated_at = now()
  WHERE org_id = _org_id
    AND consumed_at IS NULL
    AND number_value = max_num + 1;

  IF pad_len > 0 THEN
    RETURN lpad((max_num + 1)::text, pad_len, '0');
  END IF;

  RETURN (max_num + 1)::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_pending_member_registration(_member_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  org uuid;
  uid uuid;
  new_num text;
  member_row public.members%ROWTYPE;
  details jsonb;
  campaign jsonb;
  pledge_1 numeric(14, 2);
  pledge_2 numeric(14, 2);
  pledge_3 numeric(14, 2);
BEGIN
  IF NOT public.user_has_any_role(ARRAY['admin', 'treasurer']::public.app_role[]) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT *
  INTO member_row
  FROM public.members
  WHERE id = _member_id
    AND org_id = public.current_org_id()
    AND status = 'pending_offering_number'
    AND offering_number IS NULL
  FOR UPDATE;

  IF member_row.id IS NULL THEN
    RAISE EXCEPTION 'Pending registration not found';
  END IF;

  org := member_row.org_id;
  uid := member_row.user_id;
  details := COALESCE(member_row.member_details, '{}'::jsonb);

  new_num := public.next_offering_number_for_org(org);

  UPDATE public.members
  SET
    offering_number = new_num,
    status = 'active',
    updated_at = now()
  WHERE id = _member_id;

  UPDATE public.free_offering_numbers
  SET consumed_member_id = _member_id,
      updated_at = now()
  WHERE org_id = org
    AND consumed_at IS NOT NULL
    AND consumed_member_id IS NULL
    AND public.offering_number_digit_value(offering_number) = public.offering_number_digit_value(new_num);

  -- Link any offerings recorded against this number before approval.
  UPDATE public.offerings o
  SET member_id = _member_id
  WHERE o.org_id = org
    AND o.member_id IS NULL
    AND lower(btrim(COALESCE(o.offering_number_snapshot, ''))) = lower(new_num);

  campaign := details -> 'pledges_by_year' -> '2027';
  IF campaign IS NOT NULL AND NULLIF(btrim(campaign ->> 'submitted_at'), '') IS NOT NULL THEN
    pledge_1 := NULLIF(regexp_replace(COALESCE(campaign ->> 'ahadi', ''), '[^0-9.]', '', 'g'), '')::numeric(14, 2);
    pledge_2 := NULLIF(regexp_replace(COALESCE(campaign ->> 'jengo', ''), '[^0-9.]', '', 'g'), '')::numeric(14, 2);
    pledge_3 := NULLIF(regexp_replace(COALESCE(campaign ->> 'dayosisi', ''), '[^0-9.]', '', 'g'), '')::numeric(14, 2);
  ELSE
    pledge_1 := NULLIF(regexp_replace(COALESCE(details ->> 'pledge_1', ''), '[^0-9.]', '', 'g'), '')::numeric(14, 2);
    pledge_2 := NULLIF(regexp_replace(COALESCE(details ->> 'pledge_2', ''), '[^0-9.]', '', 'g'), '')::numeric(14, 2);
    pledge_3 := NULLIF(regexp_replace(COALESCE(details ->> 'pledge_3', ''), '[^0-9.]', '', 'g'), '')::numeric(14, 2);
  END IF;

  INSERT INTO public.member_seeds (
    org_id,
    offering_number,
    full_name,
    gender,
    phone,
    pledge_ahadi,
    pledge_jengo,
    pledge_dayosisi,
    raw,
    updated_at
  )
  VALUES (
    org,
    new_num,
    COALESCE(NULLIF(btrim(details ->> 'full_name'), ''), (SELECT full_name FROM public.profiles WHERE id = uid), 'Member'),
    NULLIF(btrim(details ->> 'gender'), ''),
    COALESCE(NULLIF(btrim(member_row.phone), ''), (SELECT phone FROM public.profiles WHERE id = uid)),
    pledge_1,
    pledge_2,
    pledge_3,
    details,
    now()
  )
  ON CONFLICT (org_id, offering_number) DO UPDATE
  SET
    full_name = EXCLUDED.full_name,
    gender = EXCLUDED.gender,
    phone = EXCLUDED.phone,
    pledge_ahadi = EXCLUDED.pledge_ahadi,
    pledge_jengo = EXCLUDED.pledge_jengo,
    pledge_dayosisi = EXCLUDED.pledge_dayosisi,
    raw = EXCLUDED.raw,
    updated_at = now();

  RETURN new_num;
END;
$$;

REVOKE ALL ON FUNCTION public.offering_number_digit_value (text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.offering_number_digit_value (text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.next_offering_number_for_org (uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.next_offering_number_for_org (uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.approve_pending_member_registration (uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_pending_member_registration (uuid) TO authenticated, service_role;
