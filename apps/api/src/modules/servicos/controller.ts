import { createTenantServiceInput, savePlanServicePricesInput, updateTenantServiceInput } from '@annetec/contracts'
import { Hono } from 'hono'
import { z } from 'zod'
import { requireAuth, requireTenantRole } from '@/http/middleware/auth'
import { resolveTenant, tenantOf } from '@/http/middleware/tenant'
import { created, noContent, ok } from '@/http/respond'
import type { AppEnv } from '@/http/types'
import { json, param } from '@/http/validate'
import { recordAudit } from '@/lib/audit'
import { servicosService } from './service'

const idParam = z.object({ id: z.string().uuid() })
const planParam = z.object({ planId: z.string().uuid() })

/**
 * Catálogo de serviços e preço do associado por plano — painel do clube,
 * `/api/v1/t/:tenantSlug/servicos`. Só admin do clube (a equipe Annetec lê
 * para suporte; escrita só o superadmin, regra de `requireTenantRole`). Toda
 * escrita vai para a auditoria. A leitura pública fica em
 * `/api/v1/t/:tenantSlug/public/servicos` (tenants/public-controller).
 */
export const servicosController = new Hono<AppEnv>()
  .use('*', resolveTenant, requireAuth, requireTenantRole('admin'))

  .get('/', async c => ok(c, await servicosService.list(tenantOf(c).id)))

  .post('/', json(createTenantServiceInput), async c => {
    const input = c.req.valid('json')
    const service = await servicosService.create(tenantOf(c).id, input)
    await recordAudit(c, {
      action: 'tenant_service.created',
      resource: 'tenant_service',
      resourceId: service.id,
      metadata: { name: service.name, privatePrice: service.privatePrice },
    })
    return created(c, service)
  })

  .post('/sugeridos', async c => {
    const result = await servicosService.seedSuggested(tenantOf(c).id)
    await recordAudit(c, {
      action: 'tenant_service.seeded',
      resource: 'tenant_service',
      metadata: { created: result.created, skipped: result.skipped },
    })
    return ok(c, result)
  })

  .get('/planos/:planId', param(planParam), async c =>
    ok(c, await servicosService.planPrices(tenantOf(c).id, c.req.valid('param').planId)),
  )

  .put('/planos/:planId', param(planParam), json(savePlanServicePricesInput), async c => {
    const { planId } = c.req.valid('param')
    const input = c.req.valid('json')
    const result = await servicosService.savePlanPrices(tenantOf(c).id, planId, input)
    await recordAudit(c, {
      action: 'club_plan.service_prices_updated',
      resource: 'club_plan',
      resourceId: planId,
      metadata: { itens: input.items.length },
    })
    return ok(c, result)
  })

  .patch('/:id', param(idParam), json(updateTenantServiceInput), async c => {
    const input = c.req.valid('json')
    const service = await servicosService.update(tenantOf(c).id, c.req.valid('param').id, input)
    await recordAudit(c, {
      action: 'tenant_service.updated',
      resource: 'tenant_service',
      resourceId: service.id,
      metadata: { campos: Object.keys(input) },
    })
    return ok(c, service)
  })

  .delete('/:id', param(idParam), async c => {
    const { id } = c.req.valid('param')
    await servicosService.remove(tenantOf(c).id, id)
    await recordAudit(c, { action: 'tenant_service.deleted', resource: 'tenant_service', resourceId: id })
    return noContent(c)
  })
