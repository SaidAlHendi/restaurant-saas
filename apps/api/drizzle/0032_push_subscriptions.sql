CREATE TABLE "public"."push_subscriptions" (
  "id" uuid PRIMARY KEY NOT NULL,
  "org_id" uuid NOT NULL,
  "order_id" uuid NOT NULL,
  "endpoint" text NOT NULL,
  "p256dh" text NOT NULL,
  "auth" text NOT NULL,
  "locale" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "notified_at" timestamp with time zone,
  CONSTRAINT "push_subscriptions_locale_check" CHECK ("locale" IN ('ar', 'en')),
  CONSTRAINT "push_subscriptions_order_endpoint_unique" UNIQUE ("order_id", "endpoint"),
  CONSTRAINT "push_subscriptions_org_id_organizations_id_fk" FOREIGN KEY ("org_id")
    REFERENCES "public"."organizations" ("id") ON DELETE CASCADE,
  CONSTRAINT "push_subscriptions_order_id_org_id_orders_id_org_id_fk" FOREIGN KEY ("order_id", "org_id")
    REFERENCES "public"."orders" ("id", "org_id") ON DELETE CASCADE
);--> statement-breakpoint
ALTER TABLE "public"."push_subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."push_subscriptions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY push_subscriptions_tenant ON public.push_subscriptions
  USING (org_id = nullif(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (org_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
-- The SECURITY DEFINER helpers below run as app_owner; FORCE RLS applies to it too.
CREATE POLICY push_subscriptions_app_owner ON public.push_subscriptions
  FOR ALL TO app_owner
  USING (true)
  WITH CHECK (true);--> statement-breakpoint
-- The worker sends across organizations: it may read, mark as sent and remove, nothing else.
CREATE POLICY push_subscriptions_worker_select ON public.push_subscriptions
  FOR SELECT TO app_worker USING (true);--> statement-breakpoint
CREATE POLICY push_subscriptions_worker_update ON public.push_subscriptions
  FOR UPDATE TO app_worker USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY push_subscriptions_worker_delete ON public.push_subscriptions
  FOR DELETE TO app_worker USING (true);--> statement-breakpoint
REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC;--> statement-breakpoint
GRANT SELECT, UPDATE ("notified_at"), DELETE ON TABLE public.push_subscriptions TO app_worker;--> statement-breakpoint
-- The API only checks for waiting subscriptions and resets them; visitors write through the functions.
GRANT SELECT, UPDATE ("notified_at") ON TABLE public.push_subscriptions TO app_user;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.public_add_push_subscription(
  p_token text,
  p_id uuid,
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_locale text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order record;
BEGIN
  SELECT id, org_id, status INTO v_order
  FROM public.orders
  WHERE public_token = p_token AND public_token IS NOT NULL;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_order.status IN ('completed', 'cancelled', 'refunded') THEN
    RETURN 'closed';
  END IF;

  -- Two taps at once must not both pass the limit.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_order.id::text, 0));

  UPDATE public.push_subscriptions
  SET p256dh = p_p256dh, auth = p_auth, locale = p_locale
  WHERE order_id = v_order.id AND endpoint = p_endpoint;
  IF FOUND THEN
    RETURN 'ok';
  END IF;

  IF (SELECT count(*) FROM public.push_subscriptions WHERE order_id = v_order.id) >= 5 THEN
    RETURN 'limit';
  END IF;

  INSERT INTO public.push_subscriptions (id, org_id, order_id, endpoint, p256dh, auth, locale)
  VALUES (p_id, v_order.org_id, v_order.id, p_endpoint, p_p256dh, p_auth, p_locale);
  RETURN 'ok';
END
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.public_remove_push_subscription(p_token text, p_endpoint text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.push_subscriptions s
  USING public.orders o
  WHERE o.id = s.order_id
    AND o.public_token = p_token
    AND o.public_token IS NOT NULL
    AND s.endpoint = p_endpoint;
$$;--> statement-breakpoint
-- What the worker needs to build one notification, without giving it SELECT on orders.
CREATE OR REPLACE FUNCTION public.push_order_context(p_org_id uuid, p_order_id uuid)
RETURNS TABLE (status text, public_token text, order_number integer, pager_number integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.status::text, o.public_token, o.order_number, o.pager_number
  FROM public.orders o
  WHERE o.org_id = p_org_id AND o.id = p_order_id;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.push_purge_finished()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH removed AS (
    DELETE FROM public.push_subscriptions s
    USING public.orders o
    WHERE o.id = s.order_id
      AND o.status IN ('completed', 'cancelled', 'refunded')
      AND COALESCE(o.completed_at, o.cancelled_at, o.updated_at) < now() - interval '24 hours'
    RETURNING 1
  )
  SELECT count(*)::integer FROM removed;
$$;--> statement-breakpoint
ALTER FUNCTION public.public_add_push_subscription(text, uuid, text, text, text, text) OWNER TO app_owner;--> statement-breakpoint
ALTER FUNCTION public.public_remove_push_subscription(text, text) OWNER TO app_owner;--> statement-breakpoint
ALTER FUNCTION public.push_order_context(uuid, uuid) OWNER TO app_owner;--> statement-breakpoint
ALTER FUNCTION public.push_purge_finished() OWNER TO app_owner;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.public_add_push_subscription(text, uuid, text, text, text, text) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.public_remove_push_subscription(text, text) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.push_order_context(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.push_purge_finished() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.public_add_push_subscription(text, uuid, text, text, text, text) TO app_user;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.public_remove_push_subscription(text, text) TO app_user;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.push_order_context(uuid, uuid) TO app_worker;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.push_purge_finished() TO app_worker;--> statement-breakpoint
-- An order that goes back to the kitchen may be announced again when it is ready again.
CREATE OR REPLACE FUNCTION public.reset_push_notified()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE public.push_subscriptions SET notified_at = NULL
  WHERE order_id = NEW.id AND notified_at IS NOT NULL;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER orders_reset_push_notified
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW
  WHEN (OLD.status = 'ready' AND NEW.status IN ('placed', 'preparing'))
  EXECUTE FUNCTION public.reset_push_notified();
