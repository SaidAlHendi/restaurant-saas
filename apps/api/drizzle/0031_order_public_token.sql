ALTER TABLE "public"."orders" ADD COLUMN "public_token" text;--> statement-breakpoint
-- Backfill open orders. Two random UUIDs (244 random bits, hex, so URL-safe).
-- app_owner is subject to FORCE RLS on orders, so it is lifted for this transaction only.
ALTER TABLE "public"."orders" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "public"."orders"
  SET "public_token" = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
  WHERE "status" IN ('draft', 'placed', 'preparing', 'ready');--> statement-breakpoint
ALTER TABLE "public"."orders" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_public_token_unique" ON "public"."orders" USING btree ("public_token") WHERE "public_token" IS NOT NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.public_resolve_order(p_token text)
RETURNS TABLE (
  org_id uuid,
  order_id uuid,
  org_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ord.org_id, ord.id, o.status::text
  FROM public.orders ord
  INNER JOIN public.organizations o ON o.id = ord.org_id
  WHERE ord.public_token = p_token
    AND ord.public_token IS NOT NULL
  LIMIT 1;
$$;--> statement-breakpoint
ALTER FUNCTION public.public_resolve_order(text) OWNER TO app_owner;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.public_resolve_order(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.public_resolve_order(text) TO app_user;--> statement-breakpoint
-- SECURITY DEFINER helper runs as app_owner; FORCE RLS still applies without a matching policy.
CREATE POLICY orders_select_app_owner ON public.orders
  FOR SELECT
  TO app_owner
  USING (true);--> statement-breakpoint
INSERT INTO public.plan_features (plan_id, feature_key, limit_value) VALUES
  ('00000000-0000-4000-8000-000000001002', 'ordering.status_page', NULL),
  ('00000000-0000-4000-8000-000000001003', 'ordering.status_page', NULL),
  ('00000000-0000-4000-8000-000000001004', 'ordering.status_page', NULL)
ON CONFLICT (plan_id, feature_key) DO NOTHING;
