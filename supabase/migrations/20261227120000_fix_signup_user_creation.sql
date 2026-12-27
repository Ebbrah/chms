-- Signup was failing with Supabase "Database error creating new user".
-- handle_new_user() reads a member_seeds row into a record, then checks seed.id.
-- When no seed matches, PostgreSQL leaves that record unassigned and
-- "seed.id" raises "record seed is not assigned yet", which rolls back the
-- auth user. That happens for an offering number that is not in the seed list,
-- and for older copies of this function even when no offering number was sent.
-- Prefill is optional. A profile and member role must still be created.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  org uuid;
  disp text;
  seed record;
  offno text;
  phone text;
  parish_slug text;
  profile_email text;
  seed_raw jsonb;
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

  phone := NULLIF(
    BTRIM(
      COALESCE(
        NEW.raw_user_meta_data ->> 'phone',
        NEW.phone,
        ''
      )
    ),
    ''
  );
  -- Keep signup working even if the WhatsApp phone helper is not installed yet.
  IF to_regprocedure('public.normalize_phone_e164(text)') IS NOT NULL THEN
    phone := public.normalize_phone_e164(phone);
  END IF;

  profile_email := NULLIF(BTRIM(COALESCE(NEW.email, NEW.raw_user_meta_data ->> 'contact_email', '')), '');

  disp := COALESCE(
    NULLIF(BTRIM(COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')), ''),
    NULLIF(split_part(COALESCE(profile_email, ''), '@', 1), ''),
    'Member'
  );
  offno := NULLIF(BTRIM(COALESCE(NEW.raw_user_meta_data ->> 'offering_number', '')), '');

  INSERT INTO public.profiles (id, org_id, full_name, email, phone)
  VALUES (NEW.id, org, disp, profile_email, phone)
  ON CONFLICT (id) DO UPDATE
    SET org_id = EXCLUDED.org_id,
        full_name = EXCLUDED.full_name,
        email = COALESCE(public.profiles.email, EXCLUDED.email),
        phone = COALESCE(public.profiles.phone, EXCLUDED.phone);

  INSERT INTO public.user_roles (user_id, org_id, role)
  VALUES (NEW.id, org, 'member')
  ON CONFLICT DO NOTHING;

  -- No offering number: member row is created later during complete-registration.
  IF offno IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT *
  INTO seed
  FROM public.member_seeds s
  WHERE s.org_id = org
    AND btrim(s.offering_number) = offno
  LIMIT 1;

  -- FOUND is false when nothing matched. Do not read seed.id in that case.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  seed_raw := CASE
    WHEN seed.raw IS NOT NULL AND jsonb_typeof(seed.raw) = 'object' THEN seed.raw
    ELSE '{}'::jsonb
  END;

  -- Seed prefill must not block the account if the member row cannot be inserted
  -- (duplicate offering number, pledge payload, or a later column constraint).
  BEGIN
    INSERT INTO public.members (
      org_id,
      user_id,
      email,
      phone,
      offering_number,
      status,
      member_details
    )
    VALUES (
      org,
      NEW.id,
      profile_email,
      COALESCE(phone, seed.phone),
      offno,
      'active',
      jsonb_build_object(
        'full_name', COALESCE(seed.full_name, disp),
        'gender', COALESCE(seed.gender, ''),
        'pledge_1', COALESCE(seed.pledge_ahadi::text, ''),
        'pledge_2', COALESCE(seed.pledge_jengo::text, ''),
        'pledge_3', COALESCE(seed.pledge_dayosisi::text, '')
      ) || seed_raw
    )
    ON CONFLICT DO NOTHING;
  EXCEPTION
    WHEN OTHERS THEN
      RAISE WARNING 'signup member prefill skipped for user %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION public.handle_new_user() TO supabase_auth_admin, postgres, service_role;
