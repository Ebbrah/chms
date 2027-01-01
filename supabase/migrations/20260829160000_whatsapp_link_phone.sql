-- Link existing members to a WhatsApp number via offering number + OTP.

ALTER TABLE public.auth_phone_otp_challenges
DROP CONSTRAINT IF EXISTS auth_phone_otp_challenges_purpose_check;

ALTER TABLE public.auth_phone_otp_challenges
ADD CONSTRAINT auth_phone_otp_challenges_purpose_check
CHECK (purpose IN ('login', 'signup', 'link_whatsapp'));

CREATE OR REPLACE FUNCTION public.find_user_id_by_offering_in_org(
  _org_id uuid,
  _offering_number text
)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.user_id
  FROM public.members m
  WHERE m.org_id = _org_id
    AND lower(trim(m.offering_number)) = lower(trim(_offering_number))
    AND m.user_id IS NOT NULL
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.find_user_id_by_offering_in_org (uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_user_id_by_offering_in_org (uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.link_member_whatsapp_phone(
  _org_id uuid,
  _user_id uuid,
  _phone_e164 text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _phone_e164 IS NULL OR trim(_phone_e164) = '' THEN
    RAISE EXCEPTION 'Phone is required';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.org_id = _org_id
      AND p.id <> _user_id
      AND public.normalize_phone_e164(p.phone) = _phone_e164
  ) THEN
    RAISE EXCEPTION 'This WhatsApp number is already linked to another member.';
  END IF;

  UPDATE public.profiles
  SET phone = _phone_e164,
      updated_at = now()
  WHERE id = _user_id
    AND org_id = _org_id;

  UPDATE public.members
  SET phone = _phone_e164,
      updated_at = now()
  WHERE user_id = _user_id
    AND org_id = _org_id;

  UPDATE auth.users
  SET phone = _phone_e164,
      raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb)
        || jsonb_build_object('phone', _phone_e164, 'auth_channel', 'whatsapp')
  WHERE id = _user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.link_member_whatsapp_phone (uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.link_member_whatsapp_phone (uuid, uuid, text) TO service_role;
