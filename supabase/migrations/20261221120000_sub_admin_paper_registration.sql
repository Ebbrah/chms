-- Sub Admin (Kijitonyama / single-parish): paper registration into member_seeds
-- plus the same RLS rights as Mzee wa kanisa (church_elder).
-- WhatsApp OTP signup then copies the seed onto the new member row.

ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'sub_admin';

-- Sub Admin inherits every policy that checks church_elder.
CREATE OR REPLACE FUNCTION public.user_has_role_key(_role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = auth.uid()
      AND ur.org_id = public.current_org_id()
      AND (
        ur.role::text = _role
        OR (_role = 'church_elder' AND ur.role::text = 'sub_admin')
      )
  )
$$;

CREATE OR REPLACE FUNCTION public.user_can_enter_paper_members()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.can_finance() OR public.user_has_role_key('sub_admin')
$$;

GRANT EXECUTE ON FUNCTION public.user_has_role_key(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.user_can_enter_paper_members() TO authenticated;

-- Paper members may not have an offering number yet.
ALTER TABLE public.member_seeds
  ALTER COLUMN offering_number DROP NOT NULL;

ALTER TABLE public.member_seeds
  DROP CONSTRAINT IF EXISTS member_seeds_org_id_offering_number_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_member_seeds_org_offering_number_uniq
  ON public.member_seeds (org_id, offering_number)
  WHERE offering_number IS NOT NULL AND btrim(offering_number) <> '';

DROP POLICY IF EXISTS member_seeds_select ON public.member_seeds;
CREATE POLICY member_seeds_select ON public.member_seeds FOR
SELECT
  USING (
    org_id = public.current_org_id()
    AND public.user_can_enter_paper_members()
  );

DROP POLICY IF EXISTS member_seeds_write ON public.member_seeds;
CREATE POLICY member_seeds_write ON public.member_seeds FOR ALL
USING (
  org_id = public.current_org_id()
  AND public.user_can_enter_paper_members()
)
WITH CHECK (
  org_id = public.current_org_id()
  AND public.user_can_enter_paper_members()
);

-- Jumuiya / leader dropdowns on the paper registration form.
DROP POLICY IF EXISTS households_select_paper_entry ON public.households;
CREATE POLICY households_select_paper_entry ON public.households FOR
SELECT
USING (
  org_id = public.current_org_id()
  AND public.user_can_enter_paper_members()
);

DROP POLICY IF EXISTS user_roles_select_church_elder_directory ON public.user_roles;
CREATE POLICY user_roles_select_church_elder_directory ON public.user_roles FOR
SELECT
USING (
  org_id = public.current_org_id()
  AND (
    public.user_has_role_key('member')
    OR public.user_can_enter_paper_members()
  )
  AND role = 'church_elder'::public.app_role
);

DROP POLICY IF EXISTS profiles_select_member_form_leaders ON public.profiles;
CREATE POLICY profiles_select_member_form_leaders ON public.profiles FOR
SELECT
USING (
  org_id = public.current_org_id()
  AND (
    public.user_has_role_key('member')
    OR public.user_can_enter_paper_members()
  )
  AND (
    EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.user_id = profiles.id
        AND ur.org_id = profiles.org_id
        AND ur.role = 'church_elder'::public.app_role
    )
    OR EXISTS (
      SELECT 1
      FROM public.households h
      WHERE h.org_id = profiles.org_id
        AND h.chairperson_user_id = profiles.id
    )
    OR EXISTS (
      SELECT 1
      FROM public.jumuiya_chair_assignments jca
      WHERE jca.org_id = profiles.org_id
        AND jca.user_id = profiles.id
    )
    OR EXISTS (
      SELECT 1
      FROM public.jumuiya_elder_assignments jea
      WHERE jea.org_id = profiles.org_id
        AND jea.user_id = profiles.id
    )
  )
);

DROP POLICY IF EXISTS jumuiya_chairs_select_member_org ON public.jumuiya_chair_assignments;
CREATE POLICY jumuiya_chairs_select_member_org ON public.jumuiya_chair_assignments FOR
SELECT
USING (
  org_id = public.current_org_id()
  AND (
    public.user_has_role_key('member')
    OR public.user_can_enter_paper_members()
  )
);

DROP POLICY IF EXISTS jumuiya_elders_select_member_org ON public.jumuiya_elder_assignments;
CREATE POLICY jumuiya_elders_select_member_org ON public.jumuiya_elder_assignments FOR
SELECT
USING (
  org_id = public.current_org_id()
  AND (
    public.user_has_role_key('member')
    OR public.user_can_enter_paper_members()
  )
);

-- Signup: attach paper/excel seed by offering number, else by phone (no OTP profile fill).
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
