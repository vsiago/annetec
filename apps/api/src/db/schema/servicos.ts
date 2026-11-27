import { relations, sql } from 'drizzle-orm'
import { boolean, check, index, integer, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { organization } from './auth'
import { clubPlans } from './business'

/**
 * CATÁLOGO DE SERVIÇOS do inquilino (segmento `clinica`) e o preço do
 * associado por plano. Regra do preço: `resolveMemberPrice` em
 * `@annetec/contracts` (preço fixo > desconto do serviço > desconto padrão do
 * plano `club_plans.balcao_desconto_percentual` > sem desconto).
 */

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()

/** O que a clínica atende, com o preço PARTICULAR (sem plano). */
export const tenantServices = pgTable(
  'tenant_services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Texto livre; a tela sugere `CLINICAL_SPECIALTIES`. */
    specialty: text('specialty'),
    description: text('description'),
    privatePrice: numeric('private_price', { precision: 12, scale: 2 }).notNull(),
    durationMinutes: integer('duration_minutes'),
    active: boolean('active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  table => [
    index('tenant_services_org_idx').on(table.organizationId, table.active, table.sortOrder),
    uniqueIndex('tenant_services_org_name_key').on(table.organizationId, table.name),
    check('tenant_services_private_price_check', sql`${table.privatePrice} >= 0`),
  ],
)

/**
 * Preço do serviço em um plano: desconto (%) OU preço fixo — exatamente um dos
 * dois (CHECK). Sem linha = vale o desconto padrão do plano.
 */
export const clubPlanServicePrices = pgTable(
  'club_plan_service_prices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => clubPlans.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => tenantServices.id, { onDelete: 'cascade' }),
    discountPercent: numeric('discount_percent', { precision: 5, scale: 2 }),
    memberPrice: numeric('member_price', { precision: 12, scale: 2 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  table => [
    uniqueIndex('club_plan_service_prices_plan_service_key').on(table.planId, table.serviceId),
    index('club_plan_service_prices_org_idx').on(table.organizationId),
    index('club_plan_service_prices_service_idx').on(table.serviceId),
    check(
      'club_plan_service_prices_one_value_check',
      sql`(${table.discountPercent} is null) <> (${table.memberPrice} is null)`,
    ),
    check(
      'club_plan_service_prices_discount_check',
      sql`${table.discountPercent} is null or (${table.discountPercent} >= 0 and ${table.discountPercent} <= 100)`,
    ),
    check('club_plan_service_prices_member_price_check', sql`${table.memberPrice} is null or ${table.memberPrice} >= 0`),
  ],
)

export const tenantServicesRelations = relations(tenantServices, ({ many }) => ({
  planPrices: many(clubPlanServicePrices),
}))

export const clubPlanServicePricesRelations = relations(clubPlanServicePrices, ({ one }) => ({
  plan: one(clubPlans, { fields: [clubPlanServicePrices.planId], references: [clubPlans.id] }),
  service: one(tenantServices, { fields: [clubPlanServicePrices.serviceId], references: [tenantServices.id] }),
}))

export type TenantServiceRow = typeof tenantServices.$inferSelect
export type ClubPlanServicePriceRow = typeof clubPlanServicePrices.$inferSelect
