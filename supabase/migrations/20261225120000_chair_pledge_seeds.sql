-- Chair (viti) pledge seeds: family-level Excel import, one row per offering number.
-- Cloud multi-parish database only. Do not apply this on the Kijitonyama single-parish database.
-- Parish totals use chair_pledge_groups once; each spouse still sees the same amounts.

CREATE OR REPLACE FUNCTION public.can_manage_chair_pledges()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.user_is_admin()
    OR public.user_is_treasurer()
    OR (
      public.user_has_role_key('committee_head')
      AND public.user_heads_planning_committee()
    )
$$;

GRANT EXECUTE ON FUNCTION public.can_manage_chair_pledges() TO authenticated;

CREATE TABLE IF NOT EXISTS public.chair_pledge_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  display_name text NOT NULL,
  pledged_amount numeric(14, 2) NOT NULL DEFAULT 0,
  paid_cash numeric(14, 2) NOT NULL DEFAULT 0,
  paid_bank numeric(14, 2) NOT NULL DEFAULT 0,
  paid_total numeric(14, 2) NOT NULL DEFAULT 0,
  balance numeric(14, 2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chair_pledge_groups_org ON public.chair_pledge_groups (org_id);

CREATE TABLE IF NOT EXISTS public.chair_pledge_seeds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.chair_pledge_groups (id) ON DELETE CASCADE,
  offering_number text NOT NULL,
  full_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, offering_number)
);

CREATE INDEX IF NOT EXISTS idx_chair_pledge_seeds_org_group ON public.chair_pledge_seeds (org_id, group_id);
CREATE INDEX IF NOT EXISTS idx_chair_pledge_seeds_org_offering ON public.chair_pledge_seeds (org_id, offering_number);

CREATE TABLE IF NOT EXISTS public.chair_pledge_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.chair_pledge_groups (id) ON DELETE CASCADE,
  offering_number text NOT NULL,
  amount numeric(14, 2) NOT NULL CHECK (amount > 0),
  channel text NOT NULL DEFAULT 'cash' CHECK (channel IN ('cash', 'bank')),
  recorded_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chair_pledge_payments_org_group ON public.chair_pledge_payments (org_id, group_id, created_at DESC);

ALTER TABLE public.chair_pledge_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chair_pledge_seeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chair_pledge_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY chair_pledge_groups_select_managers ON public.chair_pledge_groups FOR
SELECT
  USING (org_id = public.current_org_id() AND public.can_manage_chair_pledges());

CREATE POLICY chair_pledge_groups_select_own_member ON public.chair_pledge_groups FOR
SELECT
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1
      FROM public.chair_pledge_seeds s
      JOIN public.members m ON m.org_id = s.org_id
      WHERE s.group_id = chair_pledge_groups.id
        AND m.user_id = auth.uid()
        AND m.org_id = public.current_org_id()
        AND length(regexp_replace(coalesce(m.offering_number, ''), '[^0-9]', '', 'g')) > 0
        AND regexp_replace(coalesce(m.offering_number, ''), '[^0-9]', '', 'g')
          = regexp_replace(coalesce(s.offering_number, ''), '[^0-9]', '', 'g')
    )
  );

CREATE POLICY chair_pledge_groups_write_managers ON public.chair_pledge_groups FOR ALL
USING (org_id = public.current_org_id() AND public.can_manage_chair_pledges())
WITH CHECK (org_id = public.current_org_id() AND public.can_manage_chair_pledges());

CREATE POLICY chair_pledge_seeds_select_managers ON public.chair_pledge_seeds FOR
SELECT
  USING (org_id = public.current_org_id() AND public.can_manage_chair_pledges());

CREATE POLICY chair_pledge_seeds_select_own_member ON public.chair_pledge_seeds FOR
SELECT
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.user_id = auth.uid()
        AND m.org_id = public.current_org_id()
        AND length(regexp_replace(coalesce(m.offering_number, ''), '[^0-9]', '', 'g')) > 0
        AND regexp_replace(coalesce(m.offering_number, ''), '[^0-9]', '', 'g')
          = regexp_replace(coalesce(chair_pledge_seeds.offering_number, ''), '[^0-9]', '', 'g')
    )
  );

CREATE POLICY chair_pledge_seeds_write_managers ON public.chair_pledge_seeds FOR ALL
USING (org_id = public.current_org_id() AND public.can_manage_chair_pledges())
WITH CHECK (org_id = public.current_org_id() AND public.can_manage_chair_pledges());

CREATE POLICY chair_pledge_payments_select_managers ON public.chair_pledge_payments FOR
SELECT
  USING (org_id = public.current_org_id() AND public.can_manage_chair_pledges());

CREATE POLICY chair_pledge_payments_insert_managers ON public.chair_pledge_payments FOR INSERT
WITH CHECK (org_id = public.current_org_id() AND public.can_manage_chair_pledges());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.chair_pledge_groups TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chair_pledge_seeds TO authenticated;
GRANT SELECT, INSERT ON public.chair_pledge_payments TO authenticated;

COMMENT ON TABLE public.chair_pledge_groups IS
  'Family-level chair (viti) pledges. Counted once in parish totals even when several offering numbers share the group.';
COMMENT ON TABLE public.chair_pledge_seeds IS
  'Per offering-number lookup into a chair pledge group so each spouse can see the family pledge.';
