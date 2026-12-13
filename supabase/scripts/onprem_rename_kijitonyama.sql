-- Existing KLCERP / single-parish DB: rename parish identity after first bootstrap.
-- Safe to re-run. Does not affect cloud Ebenezer (different database).

UPDATE public.organizations
SET
  name = 'Kijitonyama LC',
  display_name = 'Kijitonyama LC'
WHERE id = '00000000-0000-4000-8000-000000000001'
  AND (
    name IN ('Kanisa la KLC', 'Kijitonyama LC')
    OR display_name IN ('Kanisa la KLC', 'Kijitonyama LC')
    OR slug = 'klc'
  );

UPDATE public.org_certificate_settings
SET
  church_name = 'Usharika wa Kijitonyama',
  diocese_name = 'Dayosisi ya Mashariki na Pwani'
WHERE org_id = '00000000-0000-4000-8000-000000000001';
