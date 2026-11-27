'use server'

import type {
  CreateTenantServiceInput,
  PlanServicePriceInput,
  PlanServicePrices,
  SeedSuggestedServicesResult,
  ServicesComparison,
  TenantService,
  UpdateTenantServiceInput,
} from '@annetec/contracts'
import { apiFetch, tenantPath } from '@/lib/api/client'
import { run, type ActionResult } from './_api-result'

/**
 * Catálogo de serviços do clube (segmento `clinica`) e preço do associado por
 * plano — `/api/v1/t/:tenantSlug/servicos` (só admin do clube) e a comparação
 * pública `/api/v1/t/:tenantSlug/public/servicos` (sem sessão).
 *
 * Constantes e a regra do preço (`CLINICAL_SPECIALTIES`,
 * `SUGGESTED_CLINIC_SERVICES`, `resolveMemberPrice`) vêm direto de
 * `@annetec/contracts`: um módulo `'use server'` só exporta função async.
 */

const enc = encodeURIComponent

/** Catálogo completo (ativos e inativos), ordenado por `sortOrder` e nome. */
export async function listServicesAction(tenantSlug: string): Promise<ActionResult<TenantService[]>> {
  return run(async () => (await apiFetch<TenantService[]>(tenantPath(tenantSlug, '/servicos'))).data)
}

export async function createServiceAction(
  tenantSlug: string,
  input: CreateTenantServiceInput,
): Promise<ActionResult<TenantService>> {
  return run(
    async () => (await apiFetch<TenantService>(tenantPath(tenantSlug, '/servicos'), { method: 'POST', body: input })).data,
  )
}

export async function updateServiceAction(
  tenantSlug: string,
  id: string,
  patch: UpdateTenantServiceInput,
): Promise<ActionResult<TenantService>> {
  return run(
    async () =>
      (await apiFetch<TenantService>(tenantPath(tenantSlug, `/servicos/${enc(id)}`), { method: 'PATCH', body: patch })).data,
  )
}

/** Apaga o serviço; os preços por plano dele somem junto. Para tirar da vitrine sem apagar, use `active: false`. */
export async function deleteServiceAction(tenantSlug: string, id: string): Promise<ActionResult<null>> {
  return run(async () => {
    await apiFetch(tenantPath(tenantSlug, `/servicos/${enc(id)}`), { method: 'DELETE' })
    return null
  })
}

/** Cria os serviços sugeridos que ainda não existem; devolve quantos criou/pulou e o catálogo atualizado. */
export async function seedSuggestedServicesAction(tenantSlug: string): Promise<ActionResult<SeedSuggestedServicesResult>> {
  return run(
    async () =>
      (await apiFetch<SeedSuggestedServicesResult>(tenantPath(tenantSlug, '/servicos/sugeridos'), { method: 'POST' })).data,
  )
}

/** Serviços ATIVOS com o que o plano define (`override`) e o preço resolvido. */
export async function getPlanServicePricesAction(
  tenantSlug: string,
  planId: string,
): Promise<ActionResult<PlanServicePrices>> {
  return run(
    async () => (await apiFetch<PlanServicePrices>(tenantPath(tenantSlug, `/servicos/planos/${enc(planId)}`))).data,
  )
}

/**
 * Upsert em lote. Por item: `memberPrice` (preço fixo) OU `discountPercent`;
 * os dois `null` removem o que o plano definia. Serviço fora da lista não muda.
 * Devolve o mesmo formato de `getPlanServicePricesAction`.
 */
export async function savePlanServicePricesAction(
  tenantSlug: string,
  planId: string,
  items: PlanServicePriceInput[],
): Promise<ActionResult<PlanServicePrices>> {
  return run(
    async () =>
      (
        await apiFetch<PlanServicePrices>(tenantPath(tenantSlug, `/servicos/planos/${enc(planId)}`), {
          method: 'PUT',
          body: { items },
        })
      ).data,
  )
}

/**
 * Comparação pública "particular × com plano" (site do clube, sem sessão).
 * `token: null` de propósito: a URL pública não pode variar com o cookie de
 * quem estiver logado (mesma regra de `tenant-public-api.ts`).
 */
export async function getPublicServicesComparisonAction(tenantSlug: string): Promise<ActionResult<ServicesComparison>> {
  return run(
    async () =>
      (await apiFetch<ServicesComparison>(tenantPath(tenantSlug, '/public/servicos'), { token: null })).data,
  )
}
