ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS owner_email text;

CREATE POLICY "kitchen owners read linked kitchens"
ON public.vendors FOR SELECT TO authenticated
USING (owner_email IS NOT NULL AND lower(owner_email) = lower(auth.jwt() ->> 'email'));

CREATE POLICY "kitchen owners update approved rates"
ON public.vendors FOR UPDATE TO authenticated
USING (owner_email IS NOT NULL AND lower(owner_email) = lower(auth.jwt() ->> 'email') AND status = 'approved')
WITH CHECK (owner_email IS NOT NULL AND lower(owner_email) = lower(auth.jwt() ->> 'email') AND status = 'approved');

DROP POLICY IF EXISTS "anyone applies" ON public.vendors;
CREATE POLICY "signed-in kitchens apply"
ON public.vendors FOR INSERT TO authenticated
WITH CHECK (status = 'pending' AND owner_email IS NOT NULL AND lower(owner_email) = lower(auth.jwt() ->> 'email'));
REVOKE INSERT ON TABLE public.vendors FROM anon;

CREATE POLICY "kitchen owners read assigned leads"
ON public.leads FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.vendors v
    WHERE v.id = leads.assigned_vendor_id
      AND v.status = 'approved'
      AND lower(v.owner_email) = lower(auth.jwt() ->> 'email')
  )
);

CREATE OR REPLACE FUNCTION public.guard_vendor_owner_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RETURN NEW;
  END IF;

  IF OLD.owner_email IS NULL
     OR lower(OLD.owner_email) IS DISTINCT FROM lower(auth.jwt() ->> 'email')
     OR OLD.status <> 'approved' THEN
    RAISE EXCEPTION 'Only the approved kitchen owner may change its plate rate';
  END IF;

  IF ROW(NEW.id, NEW.created_at, NEW.kitchen_name, NEW.city, NEW.fssai, NEW.capacity, NEW.phone, NEW.status, NEW.owner_email)
     IS DISTINCT FROM
     ROW(OLD.id, OLD.created_at, OLD.kitchen_name, OLD.city, OLD.fssai, OLD.capacity, OLD.phone, OLD.status, OLD.owner_email) THEN
    RAISE EXCEPTION 'Kitchen owners may only update the plate rate';
  END IF;

  IF NEW.price_per_plate < 50 OR NEW.price_per_plate > 5000 THEN
    RAISE EXCEPTION 'Plate rate must be between 50 and 5000';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_vendor_owner_updates ON public.vendors;
CREATE TRIGGER guard_vendor_owner_updates
BEFORE UPDATE ON public.vendors
FOR EACH ROW EXECUTE FUNCTION public.guard_vendor_owner_updates();