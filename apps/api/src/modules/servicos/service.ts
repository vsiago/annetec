import {
  SUGGESTED_CLINIC_SERVICES,
  resolveMemberPrice,
  sortClubPlansForDisplay,
  type CreateTenantServiceInput,
  type PlanServicePriceRow,
  type PlanServicePrices,
  type PublicTenantService,
  type ResolvedMemberPrice,
  type ResolvedServicePrice,
  type SavePlanServicePricesInput,
  type SeedSuggestedServicesResult,
  type ServicesComparison,
  type ServicesComparisonPlan,
  type TenantSegment,
  type TenantService,
  type UpdateTenantServiceInput,
} from '@annetec/contracts'
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db/client'
import { clubPlans, clubPlanServicePrices, tenantServices, type ClubPlanServicePriceRow, type TenantServiceRow } from '@/db/schema'
import { AppError } from '@/http/errors'
import { toClubPlan } from '@/modules/network/controller'

/**
 * Catálogo de serviços do inquilino e preço do associado por plano
 * (`@annetec/contracts/annetec/servicos.ts`). Tudo filtrado por
 * `organization_id`; o preço do associado sai SEMPRE de `resolveMemberPrice`
 * (painel, site e balcão mostram o mesmo número).
 *
 * O "desconto padrão do plano" é `club_plans.balcao_desconto_percentual`; sem
 * ele, o associado paga o particular. O padrão comercial do balcão
 * (`vendas_config.balcao_desconto_padrao`) NÃO entra aqui: é estimativa do
 * simulador para valor digitado, não preço publicado.
 */

type PlanoRow = typeof clubPlans.$inferSelect

const numero = (valor: string | number | null | undefined): number => Number(valor ?? 0)
const numeroOuNulo = (valor: string | number | null | undefined): number | null =>
  valor === null || valor === undefined ? null : Number(valor)
const dinheiro = (valor: number): string => (Math.round((valor + Number.EPSILON) * 100) / 100).toFixed(2)
const chaveNome = (nome: string): string => nome.trim().toLocaleLowerCase('pt-BR')

function isUniqueViolation(error: unknown): boolean {
  return [error, (error as { cause?: unknown } | null)?.cause].some(
    candidate => (candidate as { code?: string } | null)?.code === '23505',
  )
}

async function nomeUnico<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    if (isUniqueViolation(error)) throw AppError.conflict('Já existe um serviço com este nome')
    throw error
  }
}

export function toTenantService(row: TenantServiceRow): TenantService {
  return {
    id: row.id,
    tenantId: row.organizationId,
    name: row.name,
    specialty: row.specialty ?? null,
    description: row.description ?? null,
    privatePrice: numero(row.privatePrice),
    durationMinutes: row.durationMinutes ?? null,
    active: row.active,
    sortOrder: row.sortOrder ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** Só o que a rota pública pode expor (sem descrição interna, tenantId e datas). */
export function toPublicTenantService(row: TenantServiceRow): PublicTenantService {
  return {
    id: row.id,
    name: row.name,
    specialty: row.specialty ?? null,
    privatePrice: numero(row.privatePrice),
    durationMinutes: row.durationMinutes ?? null,
    sortOrder: row.sortOrder ?? 0,
  }
}

function ordenarServicos<T extends { sortOrder: number | null; name: string }>(lista: T[]): T[] {
  return [...lista].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name, 'pt-BR'))
}

function toComparisonPlan(row: PlanoRow): ServicesComparisonPlan {
  return {
    id: row.id,
    name: row.name,
    priceMonthly: numero(row.priceMonthly),
    balcaoDescontoPercentual: row.balcaoDescontoPercentual ?? null,
    features: row.features ?? [],
    highlight: row.highlight,
    tagline: row.tagline ?? null,
  }
}

/** Planos na ordem da vitrine (`sortClubPlansForDisplay`, a mesma de `GET /public/planos`). */
function ordenarPlanos(rows: PlanoRow[]): PlanoRow[] {
  const porId = new Map(rows.map(row => [row.id, row]))
  return sortClubPlansForDisplay(rows.map(toClubPlan)).map(plano => porId.get(plano.id)!)
}

function resolver(
  servico: Pick<TenantServiceRow, 'privatePrice'>,
  plano: Pick<PlanoRow, 'balcaoDescontoPercentual'>,
  override: Pick<ClubPlanServicePriceRow, 'discountPercent' | 'memberPrice'> | undefined,
): ResolvedMemberPrice {
  return resolveMemberPrice({
    privatePrice: numero(servico.privatePrice),
    discountPercent: numeroOuNulo(override?.discountPercent),
    memberPrice: numeroOuNulo(override?.memberPrice),
    planDefaultDiscountPercent: plano.balcaoDescontoPercentual ?? null,
  })
}

function precoResolvido(planId: string, serviceId: string, privatePrice: number, r: ResolvedMemberPrice): ResolvedServicePrice {
  return { planId, serviceId, privatePrice, ...r }
}

async function servicoDoTenant(tenantId: string, id: string): Promise<TenantServiceRow> {
  const [row] = await db
    .select()
    .from(tenantServices)
    .where(and(eq(tenantServices.organizationId, tenantId), eq(tenantServices.id, id)))
    .limit(1)
  if (!row) throw AppError.notFound('Serviço')
  return row
}

async function planoDoTenant(tenantId: string, planId: string): Promise<PlanoRow> {
  const [row] = await db
    .select()
    .from(clubPlans)
    .where(and(eq(clubPlans.organizationId, tenantId), eq(clubPlans.id, planId)))
    .limit(1)
  if (!row) throw AppError.notFound('Plano do clube')
  return row
}

async function servicosAtivos(tenantId: string): Promise<TenantServiceRow[]> {
  const rows = await db
    .select()
    .from(tenantServices)
    .where(and(eq(tenantServices.organizationId, tenantId), eq(tenantServices.active, true)))
  return ordenarServicos(rows)
}

async function overridesDosPlanos(tenantId: string, planIds: string[]): Promise<ClubPlanServicePriceRow[]> {
  if (planIds.length === 0) return []
  return db
    .select()
    .from(clubPlanServicePrices)
    .where(and(eq(clubPlanServicePrices.organizationId, tenantId), inArray(clubPlanServicePrices.planId, planIds)))
}

const chaveOverride = (planId: string, serviceId: string) => `${planId}:${serviceId}`

function colunasServico(input: UpdateTenantServiceInput) {
  return {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.specialty !== undefined ? { specialty: input.specialty } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.privatePrice !== undefined ? { privatePrice: dinheiro(input.privatePrice) } : {}),
    ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
    ...(input.active !== undefined ? { active: input.active } : {}),
    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
  }
}

export const servicosService = {
  /** Catálogo completo (ativos e inativos), na ordem de exibição. */
  async list(tenantId: string): Promise<TenantService[]> {
    const rows = await db.select().from(tenantServices).where(eq(tenantServices.organizationId, tenantId))
    return ordenarServicos(rows).map(toTenantService)
  },

  async create(tenantId: string, input: CreateTenantServiceInput): Promise<TenantService> {
    const [row] = await nomeUnico(() =>
      db
        .insert(tenantServices)
        .values({
          organizationId: tenantId,
          name: input.name,
          specialty: input.specialty ?? null,
          description: input.description ?? null,
          privatePrice: dinheiro(input.privatePrice),
          durationMinutes: input.durationMinutes ?? null,
          active: input.active ?? true,
          sortOrder: input.sortOrder ?? 0,
        })
        .returning(),
    )
    if (!row) throw new Error('Falha ao criar o serviço')
    return toTenantService(row)
  },

  async update(tenantId: string, id: string, input: UpdateTenantServiceInput): Promise<TenantService> {
    await servicoDoTenant(tenantId, id)
    const [row] = await nomeUnico(() =>
      db
        .update(tenantServices)
        .set({ ...colunasServico(input), updatedAt: new Date() })
        .where(and(eq(tenantServices.organizationId, tenantId), eq(tenantServices.id, id)))
        .returning(),
    )
    if (!row) throw AppError.notFound('Serviço')
    return toTenantService(row)
  },

  /** Apaga o serviço; os preços por plano caem junto (cascade) e o balcão guarda só o nome. */
  async remove(tenantId: string, id: string): Promise<void> {
    const apagados = await db
      .delete(tenantServices)
      .where(and(eq(tenantServices.organizationId, tenantId), eq(tenantServices.id, id)))
      .returning({ id: tenantServices.id })
    if (apagados.length === 0) throw AppError.notFound('Serviço')
  },

  /** Cria os `SUGGESTED_CLINIC_SERVICES` que ainda não existem (nome sem diferenciar maiúsculas). */
  async seedSuggested(tenantId: string): Promise<SeedSuggestedServicesResult> {
    const existentes = await db
      .select({ name: tenantServices.name, sortOrder: tenantServices.sortOrder })
      .from(tenantServices)
      .where(eq(tenantServices.organizationId, tenantId))
    const nomes = new Set(existentes.map(s => chaveNome(s.name)))
    const proximaOrdem = existentes.reduce((max, s) => Math.max(max, s.sortOrder ?? 0), -1) + 1
    const novos = SUGGESTED_CLINIC_SERVICES.filter(s => !nomes.has(chaveNome(s.name)))
    if (novos.length > 0) {
      await db
        .insert(tenantServices)
        .values(
          novos.map((s, i) => ({
            organizationId: tenantId,
            name: s.name,
            specialty: s.specialty,
            privatePrice: dinheiro(s.privatePrice),
            durationMinutes: s.durationMinutes,
            active: true,
            sortOrder: proximaOrdem + i,
          })),
        )
        .onConflictDoNothing()
    }
    return {
      created: novos.length,
      skipped: SUGGESTED_CLINIC_SERVICES.length - novos.length,
      services: await this.list(tenantId),
    }
  },

  /** Serviços ATIVOS com o que o plano define e o preço resolvido (plano de qualquer status). */
  async planPrices(tenantId: string, planId: string): Promise<PlanServicePrices> {
    const plano = await planoDoTenant(tenantId, planId)
    const [servicos, overrides] = await Promise.all([servicosAtivos(tenantId), overridesDosPlanos(tenantId, [planId])])
    const porServico = new Map(overrides.map(o => [o.serviceId, o]))
    const items: PlanServicePriceRow[] = servicos.map(servico => {
      const override = porServico.get(servico.id)
      const r = resolver(servico, plano, override)
      return {
        service: toTenantService(servico),
        override: override
          ? { discountPercent: numeroOuNulo(override.discountPercent), memberPrice: numeroOuNulo(override.memberPrice) }
          : null,
        resolved: precoResolvido(plano.id, servico.id, numero(servico.privatePrice), r),
      }
    })
    return { plan: toComparisonPlan(plano), items }
  },

  /**
   * Upsert em lote do preço dos serviços no plano. Item com `discountPercent` e
   * `memberPrice` nulos/ausentes remove o que o plano definia; serviço fora da
   * lista não muda. Tudo validado antes de gravar, gravado numa transação.
   */
  async savePlanPrices(tenantId: string, planId: string, input: SavePlanServicePricesInput): Promise<PlanServicePrices> {
    await planoDoTenant(tenantId, planId)
    const ids = input.items.map(i => i.serviceId)
    const servicos = ids.length
      ? await db
          .select()
          .from(tenantServices)
          .where(and(eq(tenantServices.organizationId, tenantId), inArray(tenantServices.id, ids)))
      : []
    const porId = new Map(servicos.map(s => [s.id, s]))
    const problemas: { path: string; message: string }[] = []
    input.items.forEach((item, i) => {
      const servico = porId.get(item.serviceId)
      if (!servico) {
        problemas.push({ path: `items.${i}.serviceId`, message: 'Serviço não encontrado neste clube' })
        return
      }
      if (item.memberPrice !== null && item.memberPrice !== undefined && item.memberPrice > numero(servico.privatePrice)) {
        problemas.push({ path: `items.${i}.memberPrice`, message: 'O preço do associado não pode passar do preço particular' })
      }
    })
    if (problemas.length > 0) throw AppError.validation(problemas)

    const agora = new Date()
    await db.transaction(async tx => {
      for (const item of input.items) {
        const discountPercent = item.discountPercent ?? null
        const memberPrice = item.memberPrice ?? null
        const alvo = and(eq(clubPlanServicePrices.planId, planId), eq(clubPlanServicePrices.serviceId, item.serviceId))
        if (discountPercent === null && memberPrice === null) {
          await tx.delete(clubPlanServicePrices).where(alvo)
          continue
        }
        const valores = {
          discountPercent: discountPercent === null ? null : discountPercent.toFixed(2),
          memberPrice: memberPrice === null ? null : dinheiro(memberPrice),
        }
        await tx
          .insert(clubPlanServicePrices)
          .values({ organizationId: tenantId, planId, serviceId: item.serviceId, ...valores })
          .onConflictDoUpdate({
            target: [clubPlanServicePrices.planId, clubPlanServicePrices.serviceId],
            set: { ...valores, updatedAt: agora },
          })
      }
    })
    return this.planPrices(tenantId, planId)
  },

  /** Comparação pública: serviços ativos × planos ativos, preço resolvido de cada par. */
  async comparison(tenantId: string, segment: TenantSegment): Promise<ServicesComparison> {
    const [servicos, planosRows] = await Promise.all([
      servicosAtivos(tenantId),
      db
        .select()
        .from(clubPlans)
        .where(and(eq(clubPlans.organizationId, tenantId), eq(clubPlans.status, 'active'))),
    ])
    const planos = ordenarPlanos(planosRows)
    const overrides = await overridesDosPlanos(
      tenantId,
      planos.map(p => p.id),
    )
    const mapa = new Map(overrides.map(o => [chaveOverride(o.planId, o.serviceId), o]))
    const prices: ResolvedServicePrice[] = []
    for (const plano of planos) {
      for (const servico of servicos) {
        const r = resolver(servico, plano, mapa.get(chaveOverride(plano.id, servico.id)))
        prices.push(precoResolvido(plano.id, servico.id, numero(servico.privatePrice), r))
      }
    }
    return {
      segment,
      services: servicos.map(toPublicTenantService),
      plans: planos.map(toComparisonPlan),
      prices,
    }
  },
}

/**
 * Para o balcão: o serviço ATIVO do clube e o preço resolvido em cada plano
 * informado. `404 Serviço` se não existir, for de outro clube ou estiver inativo.
 */
export async function precoDoServicoNosPlanos(
  tenantId: string,
  servicoId: string,
  planos: Pick<PlanoRow, 'id' | 'balcaoDescontoPercentual'>[],
): Promise<{ servico: TenantService; porPlano: Map<string, ResolvedMemberPrice> }> {
  const row = await servicoDoTenant(tenantId, servicoId)
  if (!row.active) throw AppError.notFound('Serviço')
  const overrides = await overridesDosPlanos(
    tenantId,
    planos.map(p => p.id),
  )
  const porPlanoOverride = new Map(overrides.filter(o => o.serviceId === servicoId).map(o => [o.planId, o]))
  const porPlano = new Map(planos.map(plano => [plano.id, resolver(row, plano, porPlanoOverride.get(plano.id))]))
  return { servico: toTenantService(row), porPlano }
}
