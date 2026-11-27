import { SUGGESTED_CLINIC_SERVICES } from '@annetec/contracts'
import { createMiddleware } from 'hono/factory'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Catálogo de serviços pela HTTP (app inteiro, guards reais, sessão falsa por token, banco em
 * memória): CRUD do admin, sugeridos, preço por plano, comparação pública e isolamento entre clubes.
 */

const state = vi.hoisted(() => ({ sessions: {} as Record<string, unknown> }))
const memory = vi.hoisted(() => ({ db: null as null | Record<string, unknown> }))

vi.mock('@/db/client', async () => {
  const schema = await import('@/db/schema')
  const { createMemoryDb } = await import('./helpers/memory-db')
  const instance = createMemoryDb({
    tables: [schema.organization, schema.user, schema.tenantProfiles, schema.clubPlans, schema.tenantServices, schema.clubPlanServicePrices],
    uniques: [
      { table: schema.tenantServices, keys: ['organizationId', 'name'] },
      { table: schema.clubPlanServicePrices, keys: ['planId', 'serviceId'] },
    ],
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

const uid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const PLANO_PLUS = uid(3001)
const PLANO_BASICO = uid(3002)
const PLANO_INATIVO = uid(3003)
const PLANO_B = uid(3004)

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

const S = (slug: string, caminho = '') => `/api/v1/t/${slug}/servicos${caminho}`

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
  mem().insertRow(schema.clubPlans, { id: PLANO_PLUS, organizationId: CLUBE_A.id, name: 'Plus', status: 'active', priceMonthly: '49.90', balcaoDescontoPercentual: 40, highlight: true, features: ['Consultas'], tagline: 'O mais completo' })
  mem().insertRow(schema.clubPlans, { id: PLANO_BASICO, organizationId: CLUBE_A.id, name: 'Básico', status: 'active', priceMonthly: '29.90', features: [] })
  mem().insertRow(schema.clubPlans, { id: PLANO_INATIVO, organizationId: CLUBE_A.id, name: 'Antigo', status: 'inactive', priceMonthly: '10', features: [] })
  mem().insertRow(schema.clubPlans, { id: PLANO_B, organizationId: CLUBE_B.id, name: 'Plano do B', status: 'active', priceMonthly: '99', features: [] })
})

async function criar(token: string, body: Record<string, unknown>, slug = 'clube-a') {
  const r = await call(token, 'POST', S(slug), body)
  expect(r.status).toBe(201)
  return r.body.data as Record<string, any>
}

describe('catálogo de serviços (admin)', () => {
  it('cria, lista (com inativos, na ordem), edita e apaga', async () => {
    const consulta = await criar('admin-a', { name: 'Consulta cardiologia', specialty: 'Cardiologia', privatePrice: 250, durationMinutes: 30, sortOrder: 2 })
    expect(consulta).toMatchObject({ name: 'Consulta cardiologia', specialty: 'Cardiologia', privatePrice: 250, durationMinutes: 30, active: true, sortOrder: 2, description: null, tenantId: CLUBE_A.id })
    const raiox = await criar('admin-a', { name: 'Raio-X', privatePrice: 90, specialty: '', active: false })
    expect(raiox.specialty).toBeNull()
    expect(raiox.sortOrder).toBe(0)

    const lista = await call('admin-a', 'GET', S('clube-a'))
    expect(lista.status).toBe(200)
    expect(lista.body.data.map((s: { name: string }) => s.name)).toEqual(['Raio-X', 'Consulta cardiologia'])

    const editado = await call('admin-a', 'PATCH', S('clube-a', `/${consulta.id}`), { privatePrice: 260.5, active: false })
    expect(editado.status).toBe(200)
    expect(editado.body.data).toMatchObject({ privatePrice: 260.5, active: false, name: 'Consulta cardiologia' })

    expect((await call('admin-a', 'DELETE', S('clube-a', `/${raiox.id}`))).status).toBe(200)
    expect((await call('admin-a', 'DELETE', S('clube-a', `/${raiox.id}`))).status).toBe(404)
    expect((await call('admin-a', 'GET', S('clube-a'))).body.data).toHaveLength(1)
  })

  it('valida campos e recusa nome repetido no mesmo clube (409)', async () => {
    expect((await call('admin-a', 'POST', S('clube-a'), { name: 'X', privatePrice: 10 })).status).toBe(400)
    expect((await call('admin-a', 'POST', S('clube-a'), { name: 'Consulta', privatePrice: -1 })).status).toBe(400)
    await criar('admin-a', { name: 'Consulta', privatePrice: 100 })
    expect((await call('admin-a', 'POST', S('clube-a'), { name: 'Consulta', privatePrice: 120 })).status).toBe(409)
    // Mesmo nome em outro clube pode.
    await criar('admin-b', { name: 'Consulta', privatePrice: 120 }, 'clube-b')
  })

  it('só admin do próprio clube; outro clube não enxerga nem edita', async () => {
    const consulta = await criar('admin-a', { name: 'Consulta', privatePrice: 100 })
    expect((await call('seller-a', 'GET', S('clube-a'))).status).toBe(403)
    expect((await call(null, 'GET', S('clube-a'))).status).toBe(401)
    expect((await call('admin-b', 'GET', S('clube-a'))).status).toBe(403)
    expect((await call('admin-b', 'GET', S('clube-b'))).body.data).toEqual([])
    expect((await call('admin-b', 'PATCH', S('clube-b', `/${consulta.id}`), { privatePrice: 1 })).status).toBe(404)
    expect((await call('admin-b', 'DELETE', S('clube-b', `/${consulta.id}`))).status).toBe(404)
  })

  it('sugeridos: cria em lote e pula nomes que já existem (sem diferenciar maiúsculas)', async () => {
    await criar('admin-a', { name: 'raio-x', privatePrice: 70 })
    const r = await call('admin-a', 'POST', S('clube-a', '/sugeridos'))
    expect(r.status).toBe(200)
    expect(r.body.data.created).toBe(SUGGESTED_CLINIC_SERVICES.length - 1)
    expect(r.body.data.skipped).toBe(1)
    expect(r.body.data.services).toHaveLength(SUGGESTED_CLINIC_SERVICES.length)
    expect(r.body.data.services.find((s: { name: string }) => s.name === 'raio-x').privatePrice).toBe(70)
    const de_novo = await call('admin-a', 'POST', S('clube-a', '/sugeridos'))
    expect(de_novo.body.data).toMatchObject({ created: 0, skipped: SUGGESTED_CLINIC_SERVICES.length })
  })
})

describe('preço por plano', () => {
  it('GET lista os serviços ATIVOS com override e preço resolvido; PUT faz upsert e remove', async () => {
    const consulta = await criar('admin-a', { name: 'Consulta', privatePrice: 200, sortOrder: 1 })
    const exame = await criar('admin-a', { name: 'Exame', privatePrice: 80, sortOrder: 2 })
    const inativo = await criar('admin-a', { name: 'Inativo', privatePrice: 50, active: false })

    const antes = await call('admin-a', 'GET', S('clube-a', `/planos/${PLANO_PLUS}`))
    expect(antes.status).toBe(200)
    expect(antes.body.data.plan).toMatchObject({ id: PLANO_PLUS, name: 'Plus', priceMonthly: 49.9, balcaoDescontoPercentual: 40, highlight: true, tagline: 'O mais completo' })
    expect(antes.body.data.items.map((i: any) => i.service.id)).toEqual([consulta.id, exame.id])
    expect(antes.body.data.items[0]).toMatchObject({
      override: null,
      resolved: { planId: PLANO_PLUS, serviceId: consulta.id, privatePrice: 200, discountPercent: 40, memberPrice: 120, savings: 80, source: 'plan_default' },
    })

    const salvo = await call('admin-a', 'PUT', S('clube-a', `/planos/${PLANO_PLUS}`), {
      items: [
        { serviceId: consulta.id, memberPrice: 150 },
        { serviceId: exame.id, discountPercent: 25 },
        { serviceId: inativo.id, discountPercent: 10 },
      ],
    })
    expect(salvo.status).toBe(200)
    const [itemConsulta, itemExame] = salvo.body.data.items
    expect(itemConsulta).toMatchObject({ override: { discountPercent: null, memberPrice: 150 }, resolved: { memberPrice: 150, discountPercent: 25, savings: 50, source: 'member_price' } })
    expect(itemExame).toMatchObject({ override: { discountPercent: 25, memberPrice: null }, resolved: { memberPrice: 60, discountPercent: 25, savings: 20, source: 'discount_percent' } })
    expect(mem().rows(schema.clubPlanServicePrices)).toHaveLength(3)

    // Troca de preço fixo para desconto no mesmo serviço (upsert) e remoção do outro.
    const troca = await call('admin-a', 'PUT', S('clube-a', `/planos/${PLANO_PLUS}`), {
      items: [
        { serviceId: consulta.id, discountPercent: 50, memberPrice: null },
        { serviceId: exame.id, discountPercent: null, memberPrice: null },
      ],
    })
    expect(troca.status).toBe(200)
    expect(troca.body.data.items[0].resolved).toMatchObject({ memberPrice: 100, source: 'discount_percent' })
    expect(troca.body.data.items[1]).toMatchObject({ override: null, resolved: { memberPrice: 48, source: 'plan_default' } })
    expect(mem().rows(schema.clubPlanServicePrices)).toHaveLength(2)
  })

  it('valida: ambos os campos, preço acima do particular, serviço/plano de outro clube', async () => {
    const consulta = await criar('admin-a', { name: 'Consulta', privatePrice: 200 })
    const doB = await criar('admin-b', { name: 'Do B', privatePrice: 100 }, 'clube-b')
    const put = (slug: string, plano: string, items: unknown[], token = 'admin-a') => call(token, 'PUT', S(slug, `/planos/${plano}`), { items })
    expect((await put('clube-a', PLANO_PLUS, [{ serviceId: consulta.id, discountPercent: 10, memberPrice: 100 }])).status).toBe(400)
    const acima = await put('clube-a', PLANO_PLUS, [{ serviceId: consulta.id, memberPrice: 250 }])
    expect(acima.status).toBe(400)
    expect(acima.body.error.issues[0].path).toBe('items.0.memberPrice')
    expect((await put('clube-a', PLANO_PLUS, [{ serviceId: doB.id, discountPercent: 10 }])).status).toBe(400)
    expect((await put('clube-b', PLANO_PLUS, [], 'admin-b')).status).toBe(404)
    expect((await call('admin-a', 'GET', S('clube-a', `/planos/${PLANO_B}`))).status).toBe(404)
    expect(mem().rows(schema.clubPlanServicePrices)).toHaveLength(0)
  })
})

describe('comparação pública', () => {
  it('sem login: segmento, serviços e planos ATIVOS e o preço de cada par', async () => {
    const consulta = await criar('admin-a', { name: 'Consulta', privatePrice: 200, sortOrder: 1 })
    const exame = await criar('admin-a', { name: 'Exame', privatePrice: 80, sortOrder: 2 })
    await criar('admin-a', { name: 'Inativo', privatePrice: 50, active: false })
    await call('admin-a', 'PUT', S('clube-a', `/planos/${PLANO_BASICO}`), { items: [{ serviceId: consulta.id, memberPrice: 170 }] })

    const r = await call(null, 'GET', '/api/v1/t/clube-a/public/servicos')
    expect(r.status).toBe(200)
    const data = r.body.data
    expect(data.segment).toBe('clinica')
    expect(data.services.map((s: { name: string }) => s.name)).toEqual(['Consulta', 'Exame'])
    // Destaque primeiro (ordem da vitrine); inativo fora.
    expect(data.plans.map((p: { name: string }) => p.name)).toEqual(['Plus', 'Básico'])
    expect(data.prices).toHaveLength(4)
    const preco = (planId: string, serviceId: string) => data.prices.find((p: any) => p.planId === planId && p.serviceId === serviceId)
    expect(preco(PLANO_PLUS, consulta.id)).toMatchObject({ memberPrice: 120, source: 'plan_default' })
    expect(preco(PLANO_BASICO, consulta.id)).toMatchObject({ memberPrice: 170, savings: 30, discountPercent: 15, source: 'member_price' })
    expect(preco(PLANO_BASICO, exame.id)).toMatchObject({ memberPrice: 80, savings: 0, discountPercent: 0, source: 'plan_default' })

    const b = await call(null, 'GET', '/api/v1/t/clube-b/public/servicos')
    expect(b.body.data).toMatchObject({ segment: 'organizacao', services: [], prices: [] })
  })

  it('a rota pública não expõe descrição interna, tenantId, active nem datas', async () => {
    await criar('admin-a', { name: 'Consulta', privatePrice: 200, description: 'Nota interna da clínica' })
    const r = await call(null, 'GET', '/api/v1/t/clube-a/public/servicos')
    expect(r.status).toBe(200)
    const [servico] = r.body.data.services
    expect(Object.keys(servico).sort()).toEqual(['durationMinutes', 'id', 'name', 'privatePrice', 'sortOrder', 'specialty'])
    expect(JSON.stringify(r.body)).not.toContain('Nota interna da clínica')
  })

  it('o perfil público do inquilino traz o segmento', async () => {
    const r = await call(null, 'GET', '/api/v1/t/clube-a/public')
    expect(r.status).toBe(200)
    expect(r.body.data.segment).toBe('clinica')
  })
})
