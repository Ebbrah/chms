-- Allow finance to assign offering numbers to paper registrations (no login)
-- the same way as self-service pending_offering_number rows.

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
  paper_seed_id uuid;
  next_status text;
  seed_name text;
  seed_phone text;
  updated_seed int;
BEGIN
  IF NOT public.user_has_any_role(ARRAY['admin', 'treasurer']::public.app_role[]) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT *
  INTO member_row
  FROM public.members
  WHERE id = _member_id
    AND org_id = public.current_org_id()
    AND (offering_number IS NULL OR btrim(offering_number) = '')
    AND status IN ('pending_offering_number', 'paper')
  FOR UPDATE;

  IF member_row.id IS NULL THEN
    RAISE EXCEPTION 'Pending registration not found';
  END IF;

  org := member_row.org_id;
  uid := member_row.user_id;
  details := COALESCE(member_row.member_details, '{}'::jsonb);
  -- Paper rows have no login yet; keep them on the paper list after a number is assigned.
  next_status := CASE WHEN uid IS NULL THEN 'paper' ELSE 'active' END;

  new_num := public.next_offering_number_for_org(org);

  UPDATE public.members
  SET
    offering_number = new_num,
    status = next_status,
    updated_at = now()
  WHERE id = _member_id;

  UPDATE public.free_offering_numbers
  SET consumed_member_id = _member_id,
      updated_at = now()
  WHERE org_id = org
    AND consumed_at IS NOT NULL
    AND consumed_member_id IS NULL
    AND public.offering_number_digit_value(offering_number) = public.offering_number_digit_value(new_num);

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

  seed_name := COALESCE(
    NULLIF(btrim(details ->> 'full_name'), ''),
    (SELECT full_name FROM public.profiles WHERE uid IS NOT NULL AND id = uid),
    'Member'
  );
  seed_phone := COALESCE(
    NULLIF(btrim(member_row.phone), ''),
    (SELECT phone FROM public.profiles WHERE uid IS NOT NULL AND id = uid)
  );

  paper_seed_id := NULLIF(btrim(details ->> 'paper_seed_id'), '')::uuid;
  updated_seed := 0;
  IF paper_seed_id IS NOT NULL THEN
    UPDATE public.member_seeds
    SET
      offering_number = new_num,
      full_name = seed_name,
      gender = NULLIF(btrim(details ->> 'gender'), ''),
      phone = seed_phone,
      pledge_ahadi = COALESCE(pledge_1, pledge_ahadi),
      pledge_jengo = COALESCE(pledge_2, pledge_jengo),
      pledge_dayosisi = COALESCE(pledge_3, pledge_dayosisi),
      raw = details,
      updated_at = now()
    WHERE id = paper_seed_id
      AND org_id = org;
    GET DIAGNOSTICS updated_seed = ROW_COUNT;
  END IF;

  IF updated_seed = 0 THEN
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
      seed_name,
      NULLIF(btrim(details ->> 'gender'), ''),
      seed_phone,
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
  END IF;

  RETURN new_num;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_pending_member_registration (uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_pending_member_registration (uuid) TO authenticated, service_role;
