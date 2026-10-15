CREATE OR REPLACE FUNCTION public.handle_new_user_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.user_roles(user_id, role) VALUES (NEW.id, 'user') ON CONFLICT DO NOTHING;
  IF NEW.email_confirmed_at IS NOT NULL AND lower(NEW.email) = 'mrkrishankumar@gmail.com' THEN
    INSERT INTO public.user_roles(user_id, role) VALUES (NEW.id, 'admin') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_confirmed_role ON auth.users;
CREATE TRIGGER on_auth_user_confirmed_role
AFTER UPDATE OF email_confirmed_at ON auth.users
FOR EACH ROW WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
EXECUTE FUNCTION public.handle_new_user_role();

DELETE FROM public.user_roles r USING auth.users u
WHERE r.user_id = u.id AND r.role = 'admin' AND lower(u.email) <> 'mrkrishankumar@gmail.com';
INSERT INTO public.user_roles(user_id, role)
SELECT id, 'admin' FROM auth.users WHERE lower(email) = 'mrkrishankumar@gmail.com' AND email_confirmed_at IS NOT NULL
AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.users.id AND r.role='admin');

ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.vendors ADD CONSTRAINT vendors_status_chk CHECK (status IN ('pending','approved','rejected'));
DROP POLICY IF EXISTS "anyone applies" ON public.vendors;
CREATE POLICY "anyone applies" ON public.vendors FOR INSERT TO anon, authenticated WITH CHECK (status = 'pending');
CREATE POLICY "admin updates vendors" ON public.vendors FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY "admin deletes vendors" ON public.vendors FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin'));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vendors TO authenticated;

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS assigned_vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS user_id uuid;
DROP POLICY IF EXISTS "anyone submits lead" ON public.leads;
CREATE POLICY "anyone submits lead" ON public.leads FOR INSERT TO anon, authenticated
WITH CHECK (status = 'new' AND assigned_vendor_id IS NULL AND (user_id IS NULL OR user_id = auth.uid()));
CREATE POLICY "users read own leads" ON public.leads FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS "admin updates leads" ON public.leads;
CREATE POLICY "admin updates leads" ON public.leads FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.leads TO authenticated;