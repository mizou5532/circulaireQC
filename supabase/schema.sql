-- CirculaireQC — Schéma PostgreSQL pour Supabase
-- Copier-coller ce fichier dans l'éditeur SQL de ton projet Supabase (SQL Editor -> New query -> Run)

CREATE TABLE IF NOT EXISTS public.price_snapshots (
  id BIGSERIAL PRIMARY KEY,
  flyer_id BIGINT NOT NULL,
  flyer_item_id BIGINT NOT NULL,
  merchant_id BIGINT,
  merchant_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  normalized_key TEXT NOT NULL,
  brand TEXT,
  aisle TEXT,
  price DOUBLE PRECISION NOT NULL,
  original_price DOUBLE PRECISION,
  per_100g DOUBLE PRECISION,
  per_lb DOUBLE PRECISION,
  per_100ml DOUBLE PRECISION,
  unit_badge TEXT,
  sale_story TEXT,
  cutout_image_url TEXT,
  valid_from TIMESTAMPTZ,
  valid_to TIMESTAMPTZ,
  postal_code TEXT NOT NULL,
  observed_week TEXT NOT NULL,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_flyer_item_week UNIQUE (flyer_item_id, observed_week)
);

CREATE INDEX IF NOT EXISTS idx_price_snapshots_key ON public.price_snapshots (normalized_key);
CREATE INDEX IF NOT EXISTS idx_price_snapshots_postal ON public.price_snapshots (postal_code);
CREATE INDEX IF NOT EXISTS idx_price_snapshots_merchant ON public.price_snapshots (merchant_name);
CREATE INDEX IF NOT EXISTS idx_price_snapshots_observed ON public.price_snapshots (observed_at DESC);

CREATE TABLE IF NOT EXISTS public.user_profiles (
  sync_code TEXT PRIMARY KEY,
  postal_code TEXT NOT NULL DEFAULT 'H2X1Y4',
  price_match_store TEXT NOT NULL DEFAULT 'Maxi',
  favorite_merchants_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  favorite_products_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  shopping_list_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  extras_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Sécurité : activer RLS (nos API routes serveur utilisent SUPABASE_SERVICE_ROLE_KEY qui contourne RLS en sécurité)
ALTER TABLE public.price_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

-- Permissions explicites (requis sur les projets Supabase récents pour éviter l'erreur 42501 permission denied)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.price_snapshots TO service_role;
GRANT ALL ON TABLE public.user_profiles TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT SELECT ON TABLE public.price_snapshots TO anon, authenticated;

-- Lecture publique en lecture seule des relevés de prix (optionnel si accès client direct un jour)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'price_snapshots' AND policyname = 'Public read price_snapshots'
  ) THEN
    CREATE POLICY "Public read price_snapshots"
      ON public.price_snapshots FOR SELECT
      USING (true);
  END IF;
END $$;
