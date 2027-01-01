-- Paper registration creates a church member row with no login (user_id null).
-- Sub Admins can write and read those rows. WhatsApp signup claims the row
-- instead of inserting a second member with the same offering number.

DROP POLICY IF EXISTS members_insert_paper ON public.members;
CREATE POLICY members_insert_paper ON public.members
FOR INSERT
WITH CHECK (
  org_id = public.current_org_id()
  AND public.user_can_enter_paper_members()
  AND user_id IS NULL
  AND status = 'paper'
);

DROP POLICY IF EXISTS members_update_paper ON public.members;
CREATE POLICY members_update_paper ON public.members
FOR UPDATE
USING (
  org_id = public.current_org_id()
  AND public.user_can_enter_paper_members()
  AND user_id IS NULL
  AND status = 'paper'
)
WITH CHECK (
  org_id = public.current_org_id()
  AND public.user_can_enter_paper_members()
  AND user_id IS NULL
  AND status = 'paper'
);

-- Members already entered on paper before this change live only on member_seeds.
INSERT INTO public.members (
  org_id,
  user_id,
  household_id,
  offering_number,
  join_date,
  email,
  phone,
  address,
  notes,
  pastoral_notes,
  status,
  member_details
)
SELECT
  s.org_id,
  NULL,
  (
    SELECT h.id
    FROM public.households h
    WHERE h.org_id = s.org_id
      AND h.id::text = NULLIF(BTRIM(s.raw->>'household_id'), '')
  ),
  NULLIF(BTRIM(s.offering_number), ''),
  CASE
    WHEN COALESCE(s.raw->>'join_date', '') ~ '^\d{4}-\d{2}-\d{2}$'
      THEN (s.raw->>'join_date')::date
    ELSE NULL
  END,
  NULLIF(BTRIM(COALESCE(s.raw->>'email', '')), ''),
  NULLIF(BTRIM(s.phone), ''),
  NULLIF(BTRIM(COALESCE(s.raw->>'address', '')), ''),
  NULLIF(BTRIM(COALESCE(s.raw->>'notes', '')), ''),
  NULLIF(BTRIM(COALESCE(s.raw->>'pastoral_notes', '')), ''),
  'paper',
  COALESCE(s.raw, '{}'::jsonb) || jsonb_build_object(
    'registration_source', 'paper',
    'paper_seed_id', s.id,
    'full_name', COALESCE(s.full_name, '')
  )
FROM public.member_seeds s
WHERE s.raw->>'registration_source' = 'paper'
  AND NOT EXISTS (
    SELECT 1
    FROM public.members m
    WHERE m.org_id = s.org_id
      AND (
        (
          NULLIF(BTRIM(s.offering_number), '') IS NOT NULL
          AND m.offering_number = s.offering_number
        )
        OR m.member_details->>'paper_seed_id' = s.id::text
      )
  );

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  org uuid;
  disp text;
  seed record;
  offno text;
  phone text;
  parish_slug text;
  phone_key text;
  member_offno text;
  member_status text;
  household uuid;
  join_d date;
  claimed_id uuid;
BEGIN
  parish_slug := lower(trim(COALESCE(NEW.raw_user_meta_data ->> 'parish_slug', '')));

  IF parish_slug = '' OR parish_slug IS NULL THEN
    RAISE EXCEPTION 'Signup requires a parish join link. Ask your parish for their registration URL.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT o.id INTO org
  FROM public.organizations o
  WHERE o.slug = parish_slug
    AND o.status = 'active'::public.org_status;

  IF org IS NULL THEN
    RAISE EXCEPTION 'Invalid or inactive parish join link.'
      USING ERRCODE = 'P0001';
  END IF;

  disp := COALESCE(NEW.raw_user_meta_data ->> 'full_name', split_part(NEW.email, '@', 1));
  offno := NULLIF(BTRIM(COALESCE(NEW.raw_user_meta_data ->> 'offering_number', '')), '');
  phone := NULLIF(BTRIM(COALESCE(NEW.raw_user_meta_data ->> 'phone', '')), '');
  phone_key := right(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 9);

  INSERT INTO public.profiles (id, org_id, full_name, email, phone)
  VALUES (NEW.id, org, disp, NEW.email, phone)
  ON CONFLICT (id) DO UPDATE
    SET org_id = EXCLUDED.org_id,
        full_name = EXCLUDED.full_name,
        email = EXCLUDED.email,
        phone = COALESCE(public.profiles.phone, EXCLUDED.phone);

  INSERT INTO public.user_roles (user_id, org_id, role)
  VALUES (NEW.id, org, 'member')
  ON CONFLICT DO NOTHING;

  IF offno IS NOT NULL THEN
    SELECT *
    INTO seed
    FROM public.member_seeds s
    WHERE s.org_id = org
      AND s.offering_number = offno
    LIMIT 1;
  END IF;

  IF seed.id IS NULL AND length(COALESCE(phone_key, '')) = 9 THEN
    SELECT *
    INTO seed
    FROM public.member_seeds s
    WHERE s.org_id = org
      AND right(regexp_replace(COALESCE(s.phone, ''), '[^0-9]', '', 'g'), 9) = phone_key
    ORDER BY CASE
      WHEN offno IS NOT NULL AND s.offering_number = offno THEN 0
      WHEN s.offering_number IS NOT NULL THEN 1
      ELSE 2
    END, s.updated_at DESC
    LIMIT 1;
  END IF;

  IF seed.id IS NULL THEN
    RETURN NEW;
  END IF;

  member_offno := COALESCE(offno, NULLIF(BTRIM(COALESCE(seed.offering_number, '')), ''));
  member_status := CASE
    WHEN member_offno IS NOT NULL THEN 'active'
    ELSE 'pending_offering_number'
  END;

  BEGIN
    IF NULLIF(BTRIM(COALESCE(seed.raw->>'household_id', '')), '') IS NOT NULL THEN
      household := (seed.raw->>'household_id')::uuid;
    END IF;
  EXCEPTION
    WHEN invalid_text_representation THEN
      household := NULL;
  END;

  BEGIN
    IF NULLIF(BTRIM(COALESCE(seed.raw->>'join_date', '')), '') IS NOT NULL THEN
      join_d := (seed.raw->>'join_date')::date;
    END IF;
  EXCEPTION
    WHEN invalid_datetime_format THEN
      join_d := NULL;
  END;

  UPDATE public.profiles
  SET
    full_name = COALESCE(NULLIF(BTRIM(seed.full_name), ''), full_name),
    phone = COALESCE(phone, seed.phone, profiles.phone)
  WHERE id = NEW.id;

  -- Paper registration already stored this person with no login.
  SELECT m.id INTO claimed_id
  FROM public.members m
  WHERE m.org_id = org
    AND m.user_id IS NULL
    AND (
      (member_offno IS NOT NULL AND m.offering_number = member_offno)
      OR m.member_details->>'paper_seed_id' = seed.id::text
    )
  ORDER BY CASE
    WHEN m.member_details->>'paper_seed_id' = seed.id::text THEN 0
    ELSE 1
  END
  LIMIT 1;

  IF claimed_id IS NOT NULL THEN
    UPDATE public.members
    SET
      user_id = NEW.id,
      email = COALESCE(NULLIF(BTRIM(COALESCE(seed.raw->>'email', '')), ''), NEW.email),
      phone = COALESCE(phone, seed.phone),
      offering_number = member_offno,
      status = member_status,
      household_id = household,
      join_date = join_d,
      address = NULLIF(BTRIM(COALESCE(seed.raw->>'address', '')), ''),
      notes = NULLIF(BTRIM(COALESCE(seed.raw->>'notes', '')), ''),
      pastoral_notes = NULLIF(BTRIM(COALESCE(seed.raw->>'pastoral_notes', '')), ''),
      member_details = jsonb_build_object(
        'full_name', COALESCE(seed.full_name, disp),
        'gender', COALESCE(seed.gender, ''),
        'pledge_1', COALESCE(seed.pledge_ahadi::text, ''),
        'pledge_2', COALESCE(seed.pledge_jengo::text, ''),
        'pledge_3', COALESCE(seed.pledge_dayosisi::text, '')
      ) || COALESCE(seed.raw, '{}'::jsonb) || jsonb_build_object(
        'paper_seed_id', seed.id,
        'registration_source', 'paper'
      )
    WHERE id = claimed_id
      AND user_id IS NULL;

    RETURN NEW;
  END IF;

  INSERT INTO public.members (
    org_id,
    user_id,
    email,
    phone,
    offering_number,
    status,
    household_id,
    join_date,
    address,
    notes,
    pastoral_notes,
    member_details
  )
  VALUES (
    org,
    NEW.id,
    COALESCE(NULLIF(BTRIM(COALESCE(seed.raw->>'email', '')), ''), NEW.email),
    COALESCE(phone, seed.phone),
    member_offno,
    member_status,
    household,
    join_d,
    NULLIF(BTRIM(COALESCE(seed.raw->>'address', '')), ''),
    NULLIF(BTRIM(COALESCE(seed.raw->>'notes', '')), ''),
    NULLIF(BTRIM(COALESCE(seed.raw->>'pastoral_notes', '')), ''),
    jsonb_build_object(
      'full_name', COALESCE(seed.full_name, disp),
      'gender', COALESCE(seed.gender, ''),
      'pledge_1', COALESCE(seed.pledge_ahadi::text, ''),
      'pledge_2', COALESCE(seed.pledge_jengo::text, ''),
      'pledge_3', COALESCE(seed.pledge_dayosisi::text, '')
    ) || COALESCE(seed.raw, '{}'::jsonb)
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;
