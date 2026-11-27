import { isValidCnpj, SUGGESTED_CLINIC_SERVICES } from '@annetec/contracts'
import { hashPassword } from 'better-auth/crypto'
import { and, eq, inArray } from 'drizzle-orm'
import { logger } from '@/lib/logger'
import { gerarCodigoLivre } from '@/modules/vendas-rede/agente-solo'
import { db, sql } from './client'
import {
  account,
  benefits,
  clubPlanServicePrices,
  clubPlans,
  member,
  organization,
  partners,
  sellerProfiles,
  tenantPlans,
  tenantProfiles,
  tenantServices,
  user,
  vendasAgentes,
  vendasConfig,
} from './schema'

/**
 * Clube de demonstração "Clínica Lumina": tenant, marca roxa, admin, atendente
 * de balcão, 3 planos, catálogo de 16 serviços com preços por plano,
 * benefícios e parceiros. Tudo numa execução, idempotente.
 *
 *   pnpm --filter @annetec/api demo:seed:clinica
 *   pnpm --filter @annetec/api demo:seed:clinica --limpar
 *
 * Diferente dos outros seeds de demonstração, NÃO tem a trava de
 * `NODE_ENV=production` (o objetivo é popular um ambiente de demonstração
 * publicado). Tudo fica restrito ao slug `clinica-lumina` e aos dois e-mails
 * abaixo; nada de outro clube é tocado.
 */
const SLUG = 'clinica-lumina'
const SENHA = 'Lumina@2026'
const ADMIN = { nome: 'Dra. Helena Lumina', email: 'admin@clinicalumina.com.br' }
const BALCAO = { nome: 'Juliana Recepção', email: 'balcao@clinicalumina.com.br' }
// CNPJ sintaticamente válido (dígitos verificadores corretos), de vitrine.
const CNPJ = '11222333000181'

const PLANOS = [
  {
    nome: 'Lumina Essencial', preco: 39.9, desconto: 20, destaque: false, publico: 'Individual',
    tagline: 'O primeiro passo para cuidar de você', maxDep: 0, incluidos: 0, badge: null as string | null,
    descricao: 'Consultas e exames com desconto, sem complicação.',
    features: ['Teleconsulta 24h', 'Desconto em consultas e exames', 'Desconto em farmácia parceira'],
  },
  {
    nome: 'Lumina Plus', preco: 69.9, desconto: 35, destaque: true, publico: 'Individual',
    tagline: 'O mais escolhido pelos associados', maxDep: 0, incluidos: 0, badge: 'Mais escolhido' as string | null,
    descricao: 'Mais descontos e consulta de clínico geral a preço fixo.',
    features: ['Tudo do Essencial', 'Consulta clínico geral a R$ 99', 'Check-up anual', 'Clube de vantagens'],
  },
  {
    nome: 'Lumina Família', preco: 119.9, desconto: 40, destaque: false, publico: 'Famílias',
    tagline: 'Toda a família sob a mesma luz', maxDep: 4, incluidos: 4, badge: null as string | null,
    descricao: 'Até 4 dependentes inclusos na mesma mensalidade.',
    features: ['Tudo do Plus', 'Até 4 dependentes inclusos', '50% em pediatria', 'Exames básicos a R$ 59'],
  },
]

const PRECOS: { plano: string; servico: string; fixo?: number; desconto?: number }[] = [
  { plano: 'Lumina Plus', servico: 'Consulta clínico geral', fixo: 99 },
  { plano: 'Lumina Família', servico: 'Consulta pediatria', desconto: 50 },
  { plano: 'Lumina Família', servico: 'Exames laboratoriais básicos', fixo: 59 },
  { plano: 'Lumina Essencial', servico: 'Sessão de psicologia', desconto: 25 },
]

const BENEFICIOS = [
  { nome: 'Teleconsulta 24h', categoria: 'health', descricao: 'Atendimento médico por vídeo a qualquer hora, sem custo adicional.', fornecedor: 'Lumina Digital', desconto: null },
  { nome: 'Desconto em farmácia parceira', categoria: 'pharmacy', descricao: 'Até 25% em medicamentos na Farmácia Aurora.', fornecedor: null, desconto: 25 },
  { nome: 'Check-up anual', categoria: 'health', descricao: 'Um pacote anual de exames de rotina com preço especial.', fornecedor: null, desconto: 30 },
  { nome: 'Clube de vantagens', categoria: 'discount', descricao: 'Descontos em lazer, bem-estar e educação.', fornecedor: null, desconto: 15 },
] as const

const PARCEIROS = [
  { nome: 'Farmácia Aurora', categoria: 'pharmacy', desconto: 25, frase: 'Medicamentos com preço de associado', esp: ['Medicamentos', 'Perfumaria'], rua: 'Rua Barata Ribeiro, 210', desde: '2025-03-10' },
  { nome: 'Laboratório Prisma', categoria: 'health', desconto: 35, frase: 'Resultados em 24h pelo aplicativo', esp: ['Exames laboratoriais', 'Exames de imagem'], rua: 'Av. Nossa Senhora de Copacabana, 900', desde: '2025-06-02' },
  { nome: 'Academia Vitalis', categoria: 'wellness', desconto: 20, frase: 'Sem taxa de matrícula', esp: ['Musculação', 'Pilates', 'Funcional'], rua: 'Rua Visconde de Pirajá, 330', desde: '2025-09-15' },
] as const

async function contaDe(nome: string, email: string) {
  const senhaHash = await hashPassword(SENHA)
  const existente = await db.query.user.findFirst({ where: eq(user.email, email) })
  let userId: string
  if (existente) {
    userId = existente.id
    await db
      .update(user)
      .set({ name: nome, emailVerified: true, banned: false, banReason: null, banExpires: null, updatedAt: new Date() })
      .where(eq(user.id, userId))
  } else {
    userId = crypto.randomUUID()
    await db.insert(user).values({ id: userId, name: nome, email, emailVerified: true, role: 'user' })
  }
  const [cred] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
    .limit(1)
  if (cred) {
    await db.update(account).set({ password: senhaHash, issuer: 'local:credential', updatedAt: new Date() }).where(eq(account.id, cred.id))
  } else {
    await db.insert(account).values({
      id: crypto.randomUUID(), userId, accountId: userId, providerId: 'credential', issuer: 'local:credential', password: senhaHash,
    })
  }
  return userId
}

async function vincular(orgId: string, userId: string, papel: 'admin' | 'seller') {
  const [m] = await db
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.organizationId, orgId), eq(member.userId, userId)))
    .limit(1)
  if (m) {
    await db.update(member).set({ role: papel, accessStatus: 'active', accessChangedAt: new Date() }).where(eq(member.id, m.id))
  } else {
    await db.insert(member).values({ id: crypto.randomUUID(), organizationId: orgId, userId, role: papel })
  }
}

async function limpar() {
  const org = await db.query.organization.findFirst({ where: eq(organization.slug, SLUG) })
  const users = await db.select({ id: user.id }).from(user).where(inArray(user.email, [ADMIN.email, BALCAO.email]))
  const userIds = users.map(u => u.id)
  if (org) {
    // Ordem das FKs: preços, serviços e planos, rede comercial, vínculos, perfil, organização.
    await db.delete(clubPlanServicePrices).where(eq(clubPlanServicePrices.organizationId, org.id))
    await db.delete(tenantServices).where(eq(tenantServices.organizationId, org.id))
    await db.delete(clubPlans).where(eq(clubPlans.organizationId, org.id))
    await db.delete(partners).where(eq(partners.organizationId, org.id))
    await db.delete(benefits).where(eq(benefits.organizationId, org.id))
    await db.delete(vendasAgentes).where(and(eq(vendasAgentes.scope, 'tenant'), eq(vendasAgentes.tenantId, org.id)))
    await db.delete(vendasConfig).where(and(eq(vendasConfig.scope, 'tenant'), eq(vendasConfig.tenantId, org.id)))
    await db.delete(sellerProfiles).where(eq(sellerProfiles.organizationId, org.id))
    await db.delete(member).where(eq(member.organizationId, org.id))
    await db.delete(tenantProfiles).where(eq(tenantProfiles.organizationId, org.id))
  }
  if (userIds.length > 0) await db.delete(user).where(inArray(user.id, userIds))
  if (org) await db.delete(organization).where(eq(organization.id, org.id))
  console.log(org ? `Clínica Lumina removida (${SLUG}).` : `Nada a remover: "${SLUG}" não existe.`)
}

async function semear() {
  if (!isValidCnpj(CNPJ)) throw new Error('CNPJ de demonstração inválido')

  // Plano da plataforma: o mesmo critério do seed padrão (Pro, senão o primeiro).
  const planosPlataforma = await db.select({ id: tenantPlans.id, name: tenantPlans.name }).from(tenantPlans)
  const planoPlataforma = planosPlataforma.find(p => p.name === 'Pro') ?? planosPlataforma[0]
  if (!planoPlataforma) throw new Error('Nenhum plano de inquilino (tenant_plans) cadastrado no banco.')

  // ---- Tenant -----------------------------------------------------------
  const existente = await db.query.organization.findFirst({ where: eq(organization.slug, SLUG) })
  let orgId: string
  if (existente) {
    orgId = existente.id
    await db.update(organization).set({ name: 'Clínica Lumina', updatedAt: new Date() }).where(eq(organization.id, orgId))
  } else {
    orgId = crypto.randomUUID()
    await db.insert(organization).values({ id: orgId, slug: SLUG, name: 'Clínica Lumina', createdAt: new Date() })
  }

  const perfil = {
    legalName: 'Lumina Saúde Integrada Ltda',
    document: CNPJ,
    email: 'contato@clinicalumina.com.br',
    phone: '21998765432',
    address: {
      cep: '22410002', street: 'Rua Visconde de Pirajá', number: '550', complement: 'Sala 1201',
      neighborhood: 'Ipanema', city: 'Rio de Janeiro', state: 'RJ' as const,
    },
    // O branding só aceita estas chaves (tenantBranding): sem cor de destaque,
    // tagline ou logo em data-URI (logoUrl exige http/https).
    branding: { primaryColor: '#6D28D9', secondaryColor: '#C4B5FD' },
    planId: planoPlataforma.id,
    status: 'active' as const,
    kind: 'operator' as const,
    segment: 'clinica' as const,
  }
  await db
    .insert(tenantProfiles)
    .values({ organizationId: orgId, ...perfil })
    .onConflictDoUpdate({ target: tenantProfiles.organizationId, set: { ...perfil, updatedAt: new Date() } })

  // ---- Pessoas ----------------------------------------------------------
  const adminId = await contaDe(ADMIN.nome, ADMIN.email)
  await vincular(orgId, adminId, 'admin')
  const balcaoId = await contaDe(BALCAO.nome, BALCAO.email)
  await vincular(orgId, balcaoId, 'seller')
  await db
    .insert(sellerProfiles)
    .values({ userId: balcaoId, organizationId: orgId, region: 'Rio de Janeiro - Zona Sul', salesGoal: '0', commissionRate: '0.0000' })
    .onConflictDoNothing()

  const [agente] = await db
    .select({ id: vendasAgentes.id })
    .from(vendasAgentes)
    .where(and(eq(vendasAgentes.userId, balcaoId), eq(vendasAgentes.scope, 'tenant'), eq(vendasAgentes.tenantId, orgId)))
    .limit(1)
  if (agente) {
    await db.update(vendasAgentes).set({ papel: 'balcao', ativo: true, nome: BALCAO.nome, updatedAt: new Date() }).where(eq(vendasAgentes.id, agente.id))
  } else {
    await db.insert(vendasAgentes).values({
      scope: 'tenant', tenantId: orgId, userId: balcaoId, papel: 'balcao',
      codigoIndicacao: await gerarCodigoLivre(), ativo: true, nome: BALCAO.nome,
    })
  }
  // Regra comercial do clube (padrões da tabela; o balcão lê daqui).
  await db.insert(vendasConfig).values({ scope: 'tenant', tenantId: orgId, percentualAdesao: '0' }).onConflictDoNothing()

  // ---- Planos -----------------------------------------------------------
  for (const [i, p] of PLANOS.entries()) {
    const valores = {
      description: p.descricao,
      priceMonthly: p.preco.toFixed(2),
      features: p.features,
      audience: p.publico,
      highlight: p.destaque,
      tagline: p.tagline,
      badge: p.badge,
      sortOrder: i,
      maxDependents: p.maxDep,
      includedDependents: p.incluidos,
      enrollmentFee: '0.00',
      balcaoDescontoPercentual: p.desconto,
      status: 'active' as const,
    }
    await db
      .insert(clubPlans)
      .values({ organizationId: orgId, name: p.nome, ...valores })
      .onConflictDoUpdate({ target: [clubPlans.organizationId, clubPlans.name], set: { ...valores, updatedAt: new Date() } })
  }

  // ---- Catálogo ---------------------------------------------------------
  for (const [i, s] of SUGGESTED_CLINIC_SERVICES.entries()) {
    const valores = {
      specialty: s.specialty,
      privatePrice: s.privatePrice.toFixed(2),
      durationMinutes: s.durationMinutes,
      sortOrder: i,
      active: true,
    }
    await db
      .insert(tenantServices)
      .values({ organizationId: orgId, name: s.name, ...valores })
      .onConflictDoUpdate({ target: [tenantServices.organizationId, tenantServices.name], set: { ...valores, updatedAt: new Date() } })
  }

  const [planosDb, servicosDb] = await Promise.all([
    db.select({ id: clubPlans.id, name: clubPlans.name }).from(clubPlans).where(eq(clubPlans.organizationId, orgId)),
    db.select({ id: tenantServices.id, name: tenantServices.name }).from(tenantServices).where(eq(tenantServices.organizationId, orgId)),
  ])
  const planoId = new Map(planosDb.map(p => [p.name, p.id]))
  const servicoId = new Map(servicosDb.map(s => [s.name, s.id]))
  for (const pr of PRECOS) {
    const planId = planoId.get(pr.plano)
    const serviceId = servicoId.get(pr.servico)
    if (!planId || !serviceId) throw new Error(`Preço por plano sem referência: ${pr.plano} / ${pr.servico}`)
    const valores = {
      discountPercent: pr.desconto === undefined ? null : pr.desconto.toFixed(2),
      memberPrice: pr.fixo === undefined ? null : pr.fixo.toFixed(2),
    }
    await db
      .insert(clubPlanServicePrices)
      .values({ organizationId: orgId, planId, serviceId, ...valores })
      .onConflictDoUpdate({ target: [clubPlanServicePrices.planId, clubPlanServicePrices.serviceId], set: { ...valores, updatedAt: new Date() } })
  }

  // ---- Benefícios e parceiros (sem índice único: procura por nome) -------
  for (const b of BENEFICIOS) {
    const valores = {
      description: b.descricao,
      category: b.categoria,
      discountPercent: b.desconto === null ? null : String(b.desconto),
      provider: b.fornecedor,
    }
    const [ja] = await db.select({ id: benefits.id }).from(benefits).where(and(eq(benefits.organizationId, orgId), eq(benefits.name, b.nome))).limit(1)
    if (ja) await db.update(benefits).set(valores).where(eq(benefits.id, ja.id))
    else await db.insert(benefits).values({ organizationId: orgId, name: b.nome, ...valores })
  }
  for (const p of PARCEIROS) {
    const valores = {
      tagline: p.frase,
      category: p.categoria,
      discountPercent: String(p.desconto),
      address: p.rua,
      city: 'Rio de Janeiro',
      state: 'RJ',
      phone: '2125550100',
      specialties: [...p.esp],
      since: p.desde,
      status: 'active' as const,
    }
    const [ja] = await db.select({ id: partners.id }).from(partners).where(and(eq(partners.organizationId, orgId), eq(partners.name, p.nome))).limit(1)
    if (ja) await db.update(partners).set(valores).where(eq(partners.id, ja.id))
    else await db.insert(partners).values({ organizationId: orgId, name: p.nome, ...valores })
  }

  logger.info({ orgId }, 'Clínica Lumina pronta')
  console.log(`
Clínica Lumina pronta (slug: ${SLUG})

URLs (relativas ao site):
  /${SLUG}
  /${SLUG}/planos
  /${SLUG}/admin/servicos
  /${SLUG}/balcao/comparativo
  /${SLUG}/login

Credenciais (senha ${SENHA}):
  Admin:  ${ADMIN.email}
  Balcão: ${BALCAO.email}
`)
}

async function main() {
  try {
    if (process.argv.includes('--limpar')) await limpar()
    else await semear()
  } finally {
    await sql.end()
  }
}

main().catch(error => {
  logger.error({ err: error }, 'Falha ao semear a Clínica Lumina')
  console.error(error)
  process.exit(1)
})
