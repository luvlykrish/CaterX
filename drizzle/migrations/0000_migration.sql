CREATE TYPE public.app_role AS ENUM ('admin','user');
CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  UNIQUE(user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read own roles" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

-- First user to sign up becomes the platform owner (admin)
CREATE OR REPLACE FUNCTION public.handle_new_user_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'admin') THEN
    INSERT INTO public.user_roles(user_id, role) VALUES (NEW.id, 'admin');
  ELSE
    INSERT INTO public.user_roles(user_id, role) VALUES (NEW.id, 'user');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER on_auth_user_created_role AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_role();

CREATE TABLE public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  contact_name text NOT NULL,
  business_name text,
  phone text NOT NULL,
  event_date date NOT NULL,
  location text NOT NULL,
  guests int NOT NULL,
  event_type text NOT NULL,
  diet text NOT NULL,
  meal_format text NOT NULL,
  price_min int NOT NULL,
  price_max int NOT NULL,
  whatsapp_optin boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'new'
);
GRANT INSERT ON public.leads TO anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON public.leads TO authenticated;
GRANT ALL ON public.leads TO service_role;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "anyone submits lead" ON public.leads FOR INSERT TO anon, authenticated WITH CHECK (status = 'new');
CREATE POLICY "admin reads leads" ON public.leads FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE POLICY "admin updates leads" ON public.leads FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE POLICY "admin deletes leads" ON public.leads FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin'));

CREATE TABLE public.vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  kitchen_name text NOT NULL,
  city text NOT NULL,
  fssai text NOT NULL,
  capacity int NOT NULL,
  price_per_plate int NOT NULL,
  phone text
);
GRANT INSERT ON public.vendors TO anon, authenticated;
GRANT SELECT ON public.vendors TO authenticated;
GRANT ALL ON public.vendors TO service_role;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
CREATE POLICY "anyone applies" ON public.vendors FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "admin reads vendors" ON public.vendors FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));

INSERT INTO public.leads (contact_name, business_name, phone, event_date, location, guests, event_type, diet, meal_format, price_min, price_max, status) VALUES
('Priya Sharma','Infosys Pune','+919812345670','2026-10-28','Hinjewadi Phase 1, Pune',100,'Corporate Lunch','Pure Veg','Full Buffet',350,450,'new'),
('Rahul Mehta',NULL,'+919820011223','2026-11-02','Bandra West, Mumbai',60,'House Party','Non-Veg Mix','Full Buffet',420,540,'broadcasted'),
('Anjali Verma','Verma Family','+919911223344','2026-12-12','Chattarpur Farms, Delhi',400,'Wedding Buffet','Pure Veg','Full Buffet',550,750,'assigned'),
('Karan Singh','Zomato HQ','+919876501234','2026-10-20','Sector 44, Gurugram',250,'Corporate Lunch','Non-Veg Mix','Thali Box',240,310,'deposit'),
('Neha Gupta','Razorpay','+919900112233','2026-09-30','Koramangala, Bengaluru',150,'Corporate Lunch','Pure Veg','Thali Box',200,260,'completed');

INSERT INTO public.vendors (kitchen_name, city, fssai, capacity, price_per_plate, phone) VALUES
('Annapurna Kitchens','Pune','11521998000123',800,240,'+919800000001'),
('Spice Route Caterers','Mumbai','11519012000456',500,300,'+919800000002'),
('Royal Rasoi','Delhi','10019022000789',1500,380,'+919800000003');