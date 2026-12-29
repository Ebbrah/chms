-- Offering-card signup was still raising "Database error creating new user".
-- handle_new_user() runs inside the auth.users insert. When metadata includes
-- an offering number, linking that card (missing seed row, duplicate card, or
-- a later offerings/pledge trigger) rolled the new login back.
-- Registrations without a number returned before that work, so only card
-- holders failed. Linking is optional: the profile and member role must commit.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  org uuid;
  disp text;
  offno text;
  phone text;
  parish_slug text;
  profile_email text;
  seed_json jsonb;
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

  -- Card linking must not roll back the auth user.
  BEGIN
    IF EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.org_id = org
        AND btrim(m.offering_number) = offno
        AND m.user_id IS NOT NULL
        AND m.user_id <> NEW.id
    ) THEN
      RETURN NEW;
    END IF;

    UPDATE public.members m
    SET
      user_id = NEW.id,
      email = COALESCE(profile_email, m.email),
      phone = COALESCE(phone, m.phone),
      status = 'active'
    WHERE m.org_id = org
      AND btrim(m.offering_number) = offno
      AND m.user_id IS NULL;

    IF FOUND THEN
      RETURN NEW;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.org_id = org
        AND btrim(m.offering_number) = offno
    ) THEN
      RETURN NEW;
    END IF;

    -- to_jsonb keeps this working if a pledge column was renamed or removed.
    SELECT to_jsonb(s) INTO seed_json
    FROM public.member_seeds s
    WHERE s.org_id = org
      AND btrim(s.offering_number) = offno
    LIMIT 1;

    seed_raw := CASE
      WHEN seed_json IS NOT NULL AND jsonb_typeof(seed_json -> 'raw') = 'object' THEN seed_json -> 'raw'
      ELSE '{}'::jsonb
    END;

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
      COALESCE(phone, NULLIF(seed_json ->> 'phone', '')),
      offno,
      'active',
      jsonb_strip_nulls(
        jsonb_build_object(
          'full_name', COALESCE(NULLIF(seed_json ->> 'full_name', ''), disp),
          'gender', COALESCE(seed_json ->> 'gender', ''),
          'pledge_1', COALESCE(seed_json ->> 'pledge_ahadi', ''),
          'pledge_2', COALESCE(seed_json ->> 'pledge_jengo', ''),
          'pledge_3', COALESCE(seed_json ->> 'pledge_dayosisi', ''),
          'paper_seed_id', seed_json ->> 'id',
          'registration_source', CASE WHEN seed_json IS NULL THEN 'signup' ELSE 'paper' END
        )
      ) || seed_raw
    );
  EXCEPTION
    WHEN OTHERS THEN
      RAISE WARNING 'signup offering link skipped for user %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION public.handle_new_user() TO supabase_auth_admin, postgres, service_role;

-- Linking past offerings must not abort member creation if that update fails.
CREATE OR REPLACE FUNCTION public.link_unassigned_offerings_to_member()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  normalized_offering_number text;
BEGIN
  normalized_offering_number := NULLIF(BTRIM(COALESCE(NEW.offering_number, '')), '');

  IF normalized_offering_number IS NULL THEN
    RETURN NEW;
  END IF;

  BEGIN
    UPDATE public.offerings
       SET member_id = NEW.id
     WHERE org_id = NEW.org_id
       AND member_id IS NULL
       AND lower(BTRIM(COALESCE(offering_number_snapshot, ''))) = lower(normalized_offering_number);
  EXCEPTION
    WHEN OTHERS THEN
      RAISE WARNING 'offering link skipped for member %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;
