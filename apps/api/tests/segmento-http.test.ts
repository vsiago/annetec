import { createMiddleware } from 'hono/factory'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Troca do tipo de negócio pelo admin do clube (`PATCH /api/v1/t/:slug/segmento`) pela HTTP:
 * guards reais, sessão falsa por token, banco em memória.
 */

const state = vi.hoisted(() => ({ sessions: {} as Record<string, unknown> }))
const memory = vi.hoisted(() => ({ db: null as null | Record<string, unknown> }))

vi.mock('@/db/client', async () => {
  const schema = await import('@/db/schema')
  const { createMemoryDb } = await import('./helpers/memory-db')
  const instance = createMemoryDb({
    tables: [schema.organization, schema.user, schema.tenantProfiles],
  })
  memory.db = instance as unknown as Record<string, unknown>
  return { db: instance.db, sql: { end: async () => {} }, schema }
})
vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async ({ headers }: { headers: Headers }) => {
        const token = headers.get('authorization')?.replace('Bearer ', '') ?? ''
        return state.sessions[token] ?? null
      }),
    },
  },
}))
vi.mock('@/lib/audit', () => ({ recordAudit: vi.fn(async () => {}), recordSystemAudit: vi.fn(async () => {}) }))
vi.mock('@/http/middleware/platform-access', () => ({
  platformAccessGuard: createMiddleware(async (_c, next) => next()),
  invalidatePlatformAccessCache: () => {},
}))
vi.mock('@/modules/activity/service', () => ({ activityService: { record: vi.fn(async () => {}) } }))
vi.mock('@/lib/background', () => ({ runInBackground: vi.fn() }))

const CLUBE_A = { id: 'org-clube-a', slug: 'clube-a', name: 'Clube A' }
const CLUBE_B = { id: 'org-clube-b', slug: 'clube-b', name: 'Clube B' }

vi.mock('@/http/middleware/tenant', () => ({
  resolveTenant: createMiddleware(async (c, next) => {
    const tenant = [
      { id: 'org-clube-a', slug: 'clube-a', name: 'Clube A' },
      { id: 'org-clube-b', slug: 'clube-b', name: 'Clube B' },
    ].find(item => item.slug === c.req.param('tenantSlug'))
    if (!tenant) return c.json({ error: { code: 'NOT_FOUND' } }, 404)
    c.set('tenant', { ...tenant, kind: 'operator' })
    await next()
  }),
  tenantOf: (c: { get: (key: 'tenant') => unknown }) => c.get('tenant'),
}))

const schema = await import('@/db/schema')
const { createApp } = await import('@/app')
type Memory = import('./helpers/memory-db').MemoryDb
const mem = () => memory.db as unknown as Memory
const app = createApp()


function tenantSession(userId: string, tenant: typeof CLUBE_A, tenantRole: 'admin' | 'seller' | 'client') {
  return {
    user: { id: userId, name: userId, email: `${userId}@clube.test`, banned: false },
    session: { id: 's' },
    membership: { scope: 'tenant', platformRole: null, tenantId: tenant.id, tenantSlug: tenant.slug, tenantRole, impersonatedBy: null },
  }
}

async function call(token: string | null, method: string, path: string, body?: unknown) {
  const response = await app.request(path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  let parsed: Record<string, any> = {}
  try {
    parsed = text ? JSON.parse(text) : {}
  } catch {
    parsed = {}
  }
  return { status: response.status, body: parsed as Record<string, any> }
}

const S = (slug: string) => `/api/v1/t/${slug}/segmento`

function perfil(org: typeof CLUBE_A, segment: 'organizacao' | 'clinica') {
  mem().insertRow(schema.organization, { id: org.id, name: org.name, slug: org.slug, createdAt: new Date() })
  mem().insertRow(schema.tenantProfiles, {
    organizationId: org.id,
    legalName: `${org.name} Ltda`,
    document: '11222333000181',
    email: 'contato@clube.test',
    phone: '2133334444',
    address: { cep: '20000000', street: 'Rua A', number: '1', neighborhood: 'Centro', city: 'Rio', state: 'RJ' },
    branding: { primaryColor: '#000000', secondaryColor: '#ffffff' },
    planId: null,
    status: 'active',
    kind: 'operator',
    segment,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
}

beforeEach(() => {
  mem().reset()
  state.sessions = {
    'admin-a': tenantSession('admin-a', CLUBE_A, 'admin'),
    'admin-b': tenantSession('admin-b', CLUBE_B, 'admin'),
    'seller-a': tenantSession('seller-a', CLUBE_A, 'seller'),
  }
  perfil(CLUBE_A, 'clinica')
  perfil(CLUBE_B, 'organizacao')
  // plano removido
  // plano removido
  // plano removido
  // plano removido
})


const segmentoDe = (org: typeof CLUBE_A) =>
  (mem().rows(schema.tenantProfiles) as unknown as Array<{ organizationId: string; segment: string }>).find(
    row => row.organizationId === org.id,
  )?.segment

describe('PATCH /t/:slug/segmento', () => {
  it('admin do clube troca o tipo de negócio e recebe o cadastro atualizado', async () => {
    const r = await call('admin-a', 'PATCH', S('clube-a'), { segment: 'organizacao' })
    expect(r.status).toBe(200)
    expect(r.body.data.segment).toBe('organizacao')
    expect(r.body.data.slug).toBe('clube-a')
    expect(segmentoDe(CLUBE_A)).toBe('organizacao')

    const volta = await call('admin-a', 'PATCH', S('clube-a'), { segment: 'clinica' })
    expect(volta.status).toBe(200)
    expect(volta.body.data.segment).toBe('clinica')
    expect(segmentoDe(CLUBE_A)).toBe('clinica')
  })

  it('valor inválido responde 422/400 e não grava', async () => {
    const r = await call('admin-a', 'PATCH', S('clube-a'), { segment: 'hospital' })
    expect([400, 422]).toContain(r.status)
    expect(segmentoDe(CLUBE_A)).toBe('clinica')
  })

  it('vendedor recebe 403', async () => {
    const r = await call('seller-a', 'PATCH', S('clube-a'), { segment: 'organizacao' })
    expect(r.status).toBe(403)
    expect(segmentoDe(CLUBE_A)).toBe('clinica')
  })

  it('admin de outro clube recebe 403 e nada muda', async () => {
    const r = await call('admin-b', 'PATCH', S('clube-a'), { segment: 'organizacao' })
    expect(r.status).toBe(403)
    expect(segmentoDe(CLUBE_A)).toBe('clinica')
    expect(segmentoDe(CLUBE_B)).toBe('organizacao')
  })

  it('sem sessão recebe 401', async () => {
    const r = await call(null, 'PATCH', S('clube-a'), { segment: 'organizacao' })
    expect(r.status).toBe(401)
  })
})
