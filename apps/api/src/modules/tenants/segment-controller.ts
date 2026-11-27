import { updateTenantSegmentInput } from '@annetec/contracts'
import { Hono } from 'hono'
import { requireAuth, requireTenantRole } from '@/http/middleware/auth'
import { resolveTenant, tenantOf } from '@/http/middleware/tenant'
import { ok } from '@/http/respond'
import type { AppEnv } from '@/http/types'
import { json } from '@/http/validate'
import { recordAudit } from '@/lib/audit'
import { tenantsService } from './service'

/**
 * Tipo de negócio do clube (`organizacao` | `clinica`) pelo próprio admin —
 * `PATCH /api/v1/t/:tenantSlug/segmento`. `clinica` libera o catálogo de
 * serviços. Devolve o cadastro do inquilino no mesmo formato de
 * `GET /api/v1/t/:tenantSlug/public`.
 */
export const tenantSegmentController = new Hono<AppEnv>()
  .use('*', resolveTenant, requireAuth, requireTenantRole('admin'))

  .patch('/', json(updateTenantSegmentInput), async c => {
    const id = tenantOf(c).id
    const { segment } = c.req.valid('json')
    const tenant = await tenantsService.update(id, { segment })
    await recordAudit(c, {
      action: 'tenant.segment_updated',
      resource: 'tenant',
      resourceId: id,
      organizationId: id,
      metadata: { segment },
    })
    return ok(c, tenant)
  })
