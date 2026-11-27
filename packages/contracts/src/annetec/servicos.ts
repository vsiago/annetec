import { z } from 'zod'
import { uuid } from '../common/primitives'
import { tenantSegment } from './enums'

/**
 * CATÁLOGO DE SERVIÇOS do inquilino (`tenant_services`) e preço do associado
 * por plano (`club_plan_service_prices`). Pensado para o segmento `clinica`:
 * a clínica cadastra o que atende com o preço PARTICULAR, e cada plano do
 * clube define quanto o associado paga — preço fixo ou desconto (%) por
 * serviço; sem nada definido, vale o desconto padrão do plano
 * (`club_plans.balcaoDescontoPercentual`).
 *
 * Rotas: `/api/v1/t/:tenantSlug/servicos/*` (admin do clube),
 * `/api/v1/t/:tenantSlug/public/servicos` (site, sem login) e o balcão
 * (`/api/v1/t/:tenantSlug/vendas/balcao/*`, campo `servicoId`).
 */

// ---------------------------------------------------------------------------
// Listas de apoio
// ---------------------------------------------------------------------------

/** Especialidades sugeridas no cadastro do serviço (o campo aceita texto livre). */
export const CLINICAL_SPECIALTIES = [
  'Clínica Geral',
  'Pediatria',
  'Cardiologia',
  'Dermatologia',
  'Ginecologia e Obstetrícia',
  'Ortopedia',
  'Oftalmologia',
  'Otorrinolaringologia',
  'Psicologia',
  'Psiquiatria',
  'Nutrição',
  'Fisioterapia',
  'Odontologia',
  'Endocrinologia',
  'Neurologia',
  'Urologia',
  'Exames laboratoriais',
  'Exames de imagem',
  'Outros',
] as const
export type ClinicalSpecialty = (typeof CLINICAL_SPECIALTIES)[number]

export interface SuggestedClinicService {
  name: string
  specialty: ClinicalSpecialty
  /** Preço particular sugerido (R$), editável depois. */
  privatePrice: number
  durationMinutes: number | null
}

/**
 * Serviços sugeridos para a clínica começar (`POST /servicos/sugeridos`).
 * Preços de referência de consultório particular; a clínica ajusta depois.
 */
export const SUGGESTED_CLINIC_SERVICES: readonly SuggestedClinicService[] = [
  { name: 'Consulta clínico geral', specialty: 'Clínica Geral', privatePrice: 150, durationMinutes: 30 },
  { name: 'Consulta pediatria', specialty: 'Pediatria', privatePrice: 180, durationMinutes: 30 },
  { name: 'Consulta cardiologia', specialty: 'Cardiologia', privatePrice: 250, durationMinutes: 30 },
  { name: 'Consulta dermatologia', specialty: 'Dermatologia', privatePrice: 220, durationMinutes: 30 },
  { name: 'Consulta ginecologia', specialty: 'Ginecologia e Obstetrícia', privatePrice: 200, durationMinutes: 30 },
  { name: 'Consulta ortopedia', specialty: 'Ortopedia', privatePrice: 220, durationMinutes: 30 },
  { name: 'Consulta oftalmologia', specialty: 'Oftalmologia', privatePrice: 200, durationMinutes: 30 },
  { name: 'Sessão de psicologia', specialty: 'Psicologia', privatePrice: 150, durationMinutes: 50 },
  { name: 'Consulta nutrição', specialty: 'Nutrição', privatePrice: 150, durationMinutes: 45 },
  { name: 'Sessão de fisioterapia', specialty: 'Fisioterapia', privatePrice: 100, durationMinutes: 50 },
  { name: 'Avaliação odontológica', specialty: 'Odontologia', privatePrice: 120, durationMinutes: 30 },
  { name: 'Limpeza dental', specialty: 'Odontologia', privatePrice: 150, durationMinutes: 40 },
  { name: 'Exames laboratoriais básicos', specialty: 'Exames laboratoriais', privatePrice: 80, durationMinutes: null },
  { name: 'Ultrassonografia', specialty: 'Exames de imagem', privatePrice: 180, durationMinutes: 30 },
  { name: 'Eletrocardiograma', specialty: 'Cardiologia', privatePrice: 90, durationMinutes: 20 },
  { name: 'Raio-X', specialty: 'Exames de imagem', privatePrice: 90, durationMinutes: 15 },
]

// ---------------------------------------------------------------------------
// Preço do associado
// ---------------------------------------------------------------------------

/**
 * De onde saiu o preço do associado:
 *  - `member_price`: preço fixo definido no plano para o serviço;
 *  - `discount_percent`: desconto (%) definido no plano para o serviço;
 *  - `plan_default`: desconto padrão do plano (`balcaoDescontoPercentual`).
 *    Sem padrão no plano, o desconto é 0 (o associado paga o particular).
 */
export const SERVICE_PRICE_SOURCES = ['member_price', 'discount_percent', 'plan_default'] as const
export const servicePriceSource = z.enum(SERVICE_PRICE_SOURCES)
export type ServicePriceSource = z.infer<typeof servicePriceSource>

export const SERVICE_PRICE_SOURCE_LABELS: Record<ServicePriceSource, string> = {
  member_price: 'Preço fixo do plano',
  discount_percent: 'Desconto do serviço no plano',
  plan_default: 'Desconto padrão do plano',
}

const arredondar2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100
const limitar = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n))

export interface ResolveMemberPriceInput {
  /** Preço particular do serviço (R$). */
  privatePrice: number
  /** Desconto (%) do serviço NO plano (`club_plan_service_prices.discount_percent`). */
  discountPercent?: number | null
  /** Preço fixo do serviço NO plano (`club_plan_service_prices.member_price`). */
  memberPrice?: number | null
  /** Desconto padrão do plano (`club_plans.balcao_desconto_percentual`). */
  planDefaultDiscountPercent?: number | null
}

export interface ResolvedMemberPrice {
  memberPrice: number
  /** Desconto efetivo (%), 2 casas. Com preço fixo, é derivado dele. */
  discountPercent: number
  /** `privatePrice − memberPrice`, nunca negativo. */
  savings: number
  source: ServicePriceSource
}

/**
 * Preço que o associado paga. Prioridade: preço fixo do serviço no plano >
 * desconto (%) do serviço no plano > desconto padrão do plano > sem desconto.
 * Tudo em 2 casas; o preço do associado nunca passa do particular nem fica
 * negativo, e o desconto fica entre 0 e 100.
 */
export function resolveMemberPrice(input: ResolveMemberPriceInput): ResolvedMemberPrice {
  const privatePrice = arredondar2(Math.max(0, input.privatePrice))
  if (input.memberPrice !== null && input.memberPrice !== undefined) {
    const memberPrice = arredondar2(limitar(input.memberPrice, 0, privatePrice))
    const savings = arredondar2(privatePrice - memberPrice)
    const discountPercent = privatePrice > 0 ? arredondar2((savings / privatePrice) * 100) : 0
    return { memberPrice, discountPercent, savings, source: 'member_price' }
  }
  const explicito = input.discountPercent !== null && input.discountPercent !== undefined
  const base = explicito ? (input.discountPercent as number) : (input.planDefaultDiscountPercent ?? 0)
  const percentual = arredondar2(limitar(base, 0, 100))
  const memberPrice = arredondar2(privatePrice * (1 - percentual / 100))
  return {
    memberPrice,
    discountPercent: percentual,
    savings: arredondar2(privatePrice - memberPrice),
    source: explicito ? 'discount_percent' : 'plan_default',
  }
}

// ---------------------------------------------------------------------------
// Serviço
// ---------------------------------------------------------------------------

const vazioParaNulo = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? null : value)
const preco = z.number().min(0, 'O preço não pode ser negativo').max(1_000_000, 'Valor alto demais')

export const tenantService = z.object({
  id: uuid,
  tenantId: z.string(),
  name: z.string(),
  specialty: z.string().nullable(),
  description: z.string().nullable(),
  /** Preço particular (R$). */
  privatePrice: z.number(),
  durationMinutes: z.number().int().nullable(),
  active: z.boolean(),
  sortOrder: z.number().int(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
})
export type TenantService = z.infer<typeof tenantService>

/**
 * Serviço como o público vê (site, portal e balcão): sem `description` (uso
 * interno), `tenantId`, `active` e datas.
 */
export const publicTenantService = tenantService.pick({
  id: true,
  name: true,
  specialty: true,
  privatePrice: true,
  durationMinutes: true,
  sortOrder: true,
})
export type PublicTenantService = z.infer<typeof publicTenantService>

/** `POST /servicos`. */
export const createTenantServiceInput = z.object({
  name: z.string().trim().min(2, 'Informe o nome do serviço').max(120, 'Use até 120 caracteres'),
  /** Texto livre; a tela sugere `CLINICAL_SPECIALTIES`. */
  specialty: z.preprocess(vazioParaNulo, z.string().trim().max(80, 'Use até 80 caracteres').nullable().optional()),
  description: z.preprocess(vazioParaNulo, z.string().trim().max(1000, 'Use até 1000 caracteres').nullable().optional()),
  privatePrice: preco,
  durationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  /** Padrão `true`. */
  active: z.boolean().optional(),
  /** Menor primeiro; padrão 0 (empate: nome). */
  sortOrder: z.number().int().min(0).max(9999).optional(),
})
export type CreateTenantServiceInput = z.infer<typeof createTenantServiceInput>

/** `PATCH /servicos/:id`. */
export const updateTenantServiceInput = createTenantServiceInput.partial()
export type UpdateTenantServiceInput = z.infer<typeof updateTenantServiceInput>

/** Resposta de `POST /servicos/sugeridos`. */
export const seedSuggestedServicesResult = z.object({
  /** Quantos foram criados agora. */
  created: z.number().int(),
  /** Quantos já existiam (mesmo nome, sem diferenciar maiúsculas). */
  skipped: z.number().int(),
  /** Catálogo completo depois da operação. */
  services: z.array(tenantService),
})
export type SeedSuggestedServicesResult = z.infer<typeof seedSuggestedServicesResult>

// ---------------------------------------------------------------------------
// Preço por plano
// ---------------------------------------------------------------------------

/**
 * Um serviço no plano: preço fixo (`memberPrice`) OU desconto (`discountPercent`),
 * nunca os dois. Os dois nulos/ausentes = remover o que o plano definia (volta ao
 * desconto padrão do plano).
 */
export const planServicePriceInput = z
  .object({
    serviceId: uuid,
    discountPercent: z
      .number()
      .min(0, 'Desconto entre 0 e 100')
      .max(100, 'Desconto entre 0 e 100')
      .nullable()
      .optional(),
    memberPrice: preco.nullable().optional(),
  })
  .refine(
    v =>
      v.discountPercent === null ||
      v.discountPercent === undefined ||
      v.memberPrice === null ||
      v.memberPrice === undefined,
    { message: 'Informe o desconto (%) ou o preço do associado, não os dois', path: ['memberPrice'] },
  )
export type PlanServicePriceInput = z.infer<typeof planServicePriceInput>

/** `PUT /servicos/planos/:planId` (upsert em lote; serviço fora da lista não muda). */
export const savePlanServicePricesInput = z
  .object({ items: z.array(planServicePriceInput).max(500) })
  .refine(v => new Set(v.items.map(i => i.serviceId)).size === v.items.length, {
    message: 'Serviço repetido na lista',
    path: ['items'],
  })
export type SavePlanServicePricesInput = z.infer<typeof savePlanServicePricesInput>

export const resolvedServicePrice = z.object({
  planId: uuid,
  serviceId: uuid,
  privatePrice: z.number(),
  discountPercent: z.number(),
  memberPrice: z.number(),
  savings: z.number(),
  source: servicePriceSource,
})
export type ResolvedServicePrice = z.infer<typeof resolvedServicePrice>

/** Plano como aparece na comparação (recorte de `ClubPlan`). */
export const servicesComparisonPlan = z.object({
  id: uuid,
  name: z.string(),
  priceMonthly: z.number(),
  /** Desconto padrão do plano (%); `null` = sem desconto padrão. */
  balcaoDescontoPercentual: z.number().nullable(),
  features: z.array(z.string()),
  highlight: z.boolean(),
  tagline: z.string().nullable(),
})
export type ServicesComparisonPlan = z.infer<typeof servicesComparisonPlan>

/** O que o plano define para o serviço. */
export const planServiceOverride = z.object({
  discountPercent: z.number().nullable(),
  memberPrice: z.number().nullable(),
})
export type PlanServiceOverride = z.infer<typeof planServiceOverride>

export const planServicePriceRow = z.object({
  service: tenantService,
  /** `null` = o plano não definiu nada para este serviço (vale o padrão do plano). */
  override: planServiceOverride.nullable(),
  resolved: resolvedServicePrice,
})
export type PlanServicePriceRow = z.infer<typeof planServicePriceRow>

/** `GET`/`PUT /servicos/planos/:planId`: todos os serviços ATIVOS com o preço no plano. */
export const planServicePrices = z.object({
  plan: servicesComparisonPlan,
  items: z.array(planServicePriceRow),
})
export type PlanServicePrices = z.infer<typeof planServicePrices>

/**
 * `GET /t/:slug/public/servicos`: serviços ativos × planos ativos, com o preço
 * resolvido de cada par (`prices` tem `services.length × plans.length` itens).
 */
export const servicesComparison = z.object({
  segment: tenantSegment,
  services: z.array(publicTenantService),
  plans: z.array(servicesComparisonPlan),
  prices: z.array(resolvedServicePrice),
})
export type ServicesComparison = z.infer<typeof servicesComparison>
