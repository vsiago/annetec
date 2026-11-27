DO $$ BEGIN
  CREATE TYPE "public"."tenant_segment" AS ENUM('organizacao', 'clinica');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
ALTER TABLE "tenant_profiles" ADD COLUMN IF NOT EXISTS "segment" "tenant_segment" DEFAULT 'organizacao' NOT NULL;
--> statement-breakpoint
ALTER TABLE "platform_onboarding_proposals" ADD COLUMN IF NOT EXISTS "segment" "tenant_segment";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tenant_services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"specialty" text,
	"description" text,
	"private_price" numeric(12, 2) NOT NULL,
	"duration_minutes" integer,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_services_private_price_check" CHECK ("tenant_services"."private_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "club_plan_service_prices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"plan_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"discount_percent" numeric(5, 2),
	"member_price" numeric(12, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_plan_service_prices_one_value_check" CHECK (("club_plan_service_prices"."discount_percent" is null) <> ("club_plan_service_prices"."member_price" is null)),
	CONSTRAINT "club_plan_service_prices_discount_check" CHECK ("club_plan_service_prices"."discount_percent" is null or ("club_plan_service_prices"."discount_percent" >= 0 and "club_plan_service_prices"."discount_percent" <= 100)),
	CONSTRAINT "club_plan_service_prices_member_price_check" CHECK ("club_plan_service_prices"."member_price" is null or "club_plan_service_prices"."member_price" >= 0)
);
--> statement-breakpoint
ALTER TABLE "vendas_atendimentos_balcao" ADD COLUMN IF NOT EXISTS "servico_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "tenant_services" ADD CONSTRAINT "tenant_services_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "club_plan_service_prices" ADD CONSTRAINT "club_plan_service_prices_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "club_plan_service_prices" ADD CONSTRAINT "club_plan_service_prices_plan_id_club_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."club_plans"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "club_plan_service_prices" ADD CONSTRAINT "club_plan_service_prices_service_id_tenant_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."tenant_services"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "vendas_atendimentos_balcao" ADD CONSTRAINT "vendas_atendimentos_balcao_servico_id_tenant_services_id_fk" FOREIGN KEY ("servico_id") REFERENCES "public"."tenant_services"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tenant_services_org_idx" ON "tenant_services" USING btree ("organization_id","active","sort_order");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tenant_services_org_name_key" ON "tenant_services" USING btree ("organization_id","name");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "club_plan_service_prices_plan_service_key" ON "club_plan_service_prices" USING btree ("plan_id","service_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "club_plan_service_prices_org_idx" ON "club_plan_service_prices" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "club_plan_service_prices_service_idx" ON "club_plan_service_prices" USING btree ("service_id");
