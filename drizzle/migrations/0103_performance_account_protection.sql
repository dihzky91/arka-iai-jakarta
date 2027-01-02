-- PM-03: akun pemegang akses penilaian tidak boleh diambil alih lewat jalur mana pun.
-- Perubahan email/status akun tersebut memerlukan pencabutan akses lewat prosedur SQL.
CREATE FUNCTION public.performance_account_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.email IS DISTINCT FROM NEW.email OR OLD.is_active IS DISTINCT FROM NEW.is_active)
     AND EXISTS (SELECT 1 FROM public.performance_access a WHERE a.user_id = OLD.id AND a.is_active) THEN
    RAISE EXCEPTION 'performance_account_protected';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER performance_account_guard BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.performance_account_guard();

-- Link undangan memungkinkan penetapan password baru, termasuk lewat WhatsApp.
CREATE FUNCTION public.performance_invitation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'pending' AND EXISTS (
    SELECT 1 FROM public.performance_access a JOIN public.users u ON u.id = a.user_id
    WHERE a.is_active AND lower(u.email) = lower(NEW.email)
  ) THEN
    RAISE EXCEPTION 'performance_account_protected';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER performance_invitation_guard BEFORE INSERT OR UPDATE ON public.user_invitations
  FOR EACH ROW EXECUTE FUNCTION public.performance_invitation_guard();
