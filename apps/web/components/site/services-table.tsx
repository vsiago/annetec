'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Clock, Stethoscope } from 'lucide-react'
import type { ServicesComparison, ServicesComparisonPlan, PublicTenantService } from '@annetec/contracts'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { getPublicServicesComparisonAction } from '@/lib/actions/servicos-api'
import { cn } from '@/lib/utils'
import { brl } from './format'
import { Reveal, Section, SectionHeader } from './section'
import { useVitrine } from './vitrine-context'

/**
 * Cache por slug no módulo, como `use-public-plans`: home e `/planos` dividem a
 * mesma busca. Falha vira `null` (sem cache) e a seção simplesmente não aparece.
 */
const cache = new Map<string, ServicesComparison>()
const inFlight = new Map<string, Promise<ServicesComparison | null>>()

function fetchComparison(slug: string): Promise<ServicesComparison | null> {
  const pending = inFlight.get(slug)
  if (pending) return pending
  const request = getPublicServicesComparisonAction(slug)
    .then(result => (result.success ? result.data : null))
    .catch(() => null)
    .then(data => {
      // Só sucesso fica no cache: uma falha passageira não esconde a seção até recarregar a página.
      if (data) cache.set(slug, data)
      inFlight.delete(slug)
      return data
    })
  inFlight.set(slug, request)
  return request
}

/** Tabela de serviços pública do clube; `data` é `null` enquanto carrega, se falhar ou sem serviços. */
export function usePublicServices(slug: string | undefined): {
  data: ServicesComparison | null
  isLoading: boolean
} {
  const cached = slug ? cache.get(slug) : undefined
  const [data, setData] = useState<ServicesComparison | null>(cached ?? null)
  const [isLoading, setIsLoading] = useState(!!slug && cached === undefined)

  useEffect(() => {
    if (!slug) return
    let alive = true
    if (cache.has(slug)) {
      setData(cache.get(slug) ?? null)
      setIsLoading(false)
      return
    }
    setIsLoading(true)
    void fetchComparison(slug).then(result => {
      if (!alive) return
      setData(result)
      setIsLoading(false)
    })
    return () => {
      alive = false
    }
  }, [slug])

  const usable = data && data.services.length > 0 && data.plans.length > 0 ? data : null
  return { data: usable, isLoading }
}

/** Preço do serviço no plano (já resolvido pela API). */
function priceOf(data: ServicesComparison, planId: string, serviceId: string) {
  return data.prices.find(price => price.planId === planId && price.serviceId === serviceId) ?? null
}

function percentLabel(discountPercent: number, savings: number) {
  const value = Math.round(discountPercent)
  return savings > 0 && value > 0 ? `−${value}%` : null
}

function ServiceName({ service }: { service: PublicTenantService }) {
  return (
    <>
      <span className="block font-medium text-foreground">{service.name}</span>
      {(service.specialty || service.durationMinutes) && (
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {service.specialty && <span>{service.specialty}</span>}
          {service.durationMinutes ? (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3" aria-hidden="true" />
              {service.durationMinutes} min
            </span>
          ) : null}
        </span>
      )}
    </>
  )
}

function MemberPrice({
  data,
  plan,
  service,
  align = 'center',
}: {
  data: ServicesComparison
  plan: ServicesComparisonPlan
  service: PublicTenantService
  align?: 'center' | 'right'
}) {
  const price = priceOf(data, plan.id, service.id)
  if (!price) return <span className="text-muted-foreground">—</span>
  const badge = percentLabel(price.discountPercent, price.savings)
  return (
    <span className={cn('block', align === 'center' ? 'text-center' : 'text-right')}>
      <span className="block font-semibold text-foreground">{brl(price.memberPrice)}</span>
      {badge && <span className="mt-0.5 inline-block text-xs font-semibold text-emerald-700">{badge}</span>}
    </span>
  )
}

/**
 * Tabela de serviços. Sem `onlyPlanId`: Serviço | Particular | uma coluna por
 * plano (desktop) ou abas por plano (celular). Com `onlyPlanId`: modo "um
 * plano" (portal do associado): Serviço | Particular | Seu preço | Economia.
 * O modo de vários planos usa `useVitrine` (só dentro do site público).
 */
export function ServicesTable({ data, onlyPlanId }: { data: ServicesComparison; onlyPlanId?: string }) {
  const services = useMemo(
    () => [...data.services].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'pt-BR')),
    [data.services],
  )
  if (onlyPlanId) {
    const plan = data.plans.find(item => item.id === onlyPlanId)
    return plan ? <SinglePlanTable data={data} services={services} plan={plan} /> : null
  }
  return (
    <>
      <MultiPlanTable data={data} services={services} />
      <PlanTabs data={data} services={services} />
    </>
  )
}

function MultiPlanTable({ data, services }: { data: ServicesComparison; services: PublicTenantService[] }) {
  return (
    <div className="hidden overflow-clip rounded-3xl bg-white ring-1 ring-border/70 lg:block">
      <table className="w-full border-separate border-spacing-0 text-left text-sm">
        <caption className="sr-only">Preço particular e preço com cada plano, por serviço</caption>
        <thead>
          <tr>
            <th scope="col" className="border-b border-border/70 px-5 py-4 text-sm font-semibold text-muted-foreground">
              Serviço
            </th>
            <th scope="col" className="border-b border-border/70 px-4 py-4 text-center text-sm font-semibold text-muted-foreground">
              Particular
            </th>
            {data.plans.map(plan => (
              <th
                key={plan.id}
                scope="col"
                className={cn(
                  'border-b border-border/70 px-4 py-4 text-center',
                  plan.highlight ? 'bg-[color-mix(in_oklab,var(--primary)_4%,white)]' : 'bg-white',
                )}
              >
                <span className="block text-base font-bold text-foreground">{plan.name}</span>
                <span className="block text-xs font-normal text-muted-foreground">{brl(plan.priceMonthly)}/mês</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {services.map(service => (
            <tr key={service.id}>
              <th scope="row" className="border-b border-border/60 px-5 py-3.5 text-left font-normal">
                <ServiceName service={service} />
              </th>
              <td className="border-b border-border/60 px-4 py-3.5 text-center text-muted-foreground">{brl(service.privatePrice)}</td>
              {data.plans.map(plan => (
                <td key={plan.id} className={cn('border-b border-border/60 px-4 py-3.5', plan.highlight && 'bg-primary/[0.04]')}>
                  <MemberPrice data={data} plan={plan} service={service} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function PlanTabs({ data, services }: { data: ServicesComparison; services: PublicTenantService[] }) {
  const { paths } = useVitrine()
  const plans = data.plans
  const initial = (plans.find(plan => plan.highlight) ?? plans[0])?.id
  return (
    <div className="lg:hidden">
      <Tabs defaultValue={initial} className="gap-4">
        <TabsList
          aria-label="Escolha um plano para ver o preço dos serviços"
          className="h-auto w-full gap-1 overflow-x-auto rounded-2xl bg-accent/70 p-1"
          style={
            plans.length <= 4
              ? { display: 'grid', gridTemplateColumns: `repeat(${plans.length}, minmax(0, 1fr))` }
              : { display: 'flex', justifyContent: 'flex-start' }
          }
        >
          {plans.map(plan => (
            <TabsTrigger key={plan.id} value={plan.id} className="h-11 min-w-0 rounded-xl px-2 text-sm font-semibold data-[state=active]:text-primary">
              <span className="truncate">{plan.name}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        {plans.map(plan => (
          <TabsContent key={plan.id} value={plan.id}>
            <article aria-label={`Serviços no plano ${plan.name}`} className="rounded-3xl bg-white p-5 ring-1 ring-border/70 sm:p-6">
              <header className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-xl font-bold text-foreground">{plan.name}</h3>
                  <p className="text-sm text-muted-foreground">{brl(plan.priceMonthly)}/mês</p>
                </div>
                <Button size="sm" variant={plan.highlight ? 'default' : 'outline'} className="h-10 shrink-0 rounded-full px-5 font-semibold" asChild>
                  <Link href={paths.checkout(plan.id)} aria-label={`Assinar o plano ${plan.name}`}>
                    Assinar
                  </Link>
                </Button>
              </header>
              <ul className="mt-3 divide-y divide-border/60">
                {services.map(service => {
                  const price = priceOf(data, plan.id, service.id)
                  return (
                    <li key={service.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                      <span className="min-w-0">
                        <ServiceName service={service} />
                      </span>
                      <span className="shrink-0 text-right">
                        {price && price.savings > 0 && (
                          <span className="block text-xs text-muted-foreground line-through">
                            <span className="sr-only">Particular </span>
                            {brl(service.privatePrice)}
                          </span>
                        )}
                        <MemberPrice data={data} plan={plan} service={service} align="right" />
                      </span>
                    </li>
                  )
                })}
              </ul>
            </article>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}

function SinglePlanTable({
  data,
  services,
  plan,
}: {
  data: ServicesComparison
  services: PublicTenantService[]
  plan: ServicesComparisonPlan
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] text-left text-sm">
        <caption className="sr-only">Preço particular e preço no plano {plan.name}</caption>
        <thead>
          <tr className="border-b text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="py-2 pr-3">
              Serviço
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Particular
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Seu preço
            </th>
            <th scope="col" className="py-2 pl-3 text-right">
              Economia
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {services.map(service => {
            const price = priceOf(data, plan.id, service.id)
            const badge = price ? percentLabel(price.discountPercent, price.savings) : null
            return (
              <tr key={service.id}>
                <th scope="row" className="py-3 pr-3 font-normal">
                  <ServiceName service={service} />
                </th>
                <td className="px-3 py-3 text-right text-muted-foreground">{brl(service.privatePrice)}</td>
                <td className="px-3 py-3 text-right font-semibold text-foreground">{price ? brl(price.memberPrice) : '—'}</td>
                <td className="py-3 pl-3 text-right">
                  {price && price.savings > 0 ? (
                    <span className="font-semibold text-emerald-700">
                      {brl(price.savings)}
                      {badge && <span className="ml-1 text-xs">({badge})</span>}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Seção "Tabela de serviços" da página `/planos`. Só existe com serviços cadastrados. */
export function ServicesSection() {
  const { tenant } = useVitrine()
  const { data } = usePublicServices(tenant.slug)
  if (!data) return null
  return (
    <Section id="servicos" tone="soft" labelledBy="servicos-titulo">
      <SectionHeader
        id="servicos-titulo"
        eyebrow="Serviços"
        title="Tabela de serviços"
        description="O preço particular de cada atendimento e quanto você paga com cada plano."
      />
      <Reveal>
        <ServicesTable data={data} />
      </Reveal>
    </Section>
  )
}

/** Bloco da home: os 4 serviços com maior economia no plano em destaque. */
export function ServicesSavingsBlock({ tone = 'white' }: { tone?: 'white' | 'soft' }) {
  const { tenant, paths } = useVitrine()
  const { data } = usePublicServices(tenant.slug)
  const top = useMemo(() => {
    if (!data) return null
    const plan = data.plans.find(item => item.highlight) ?? data.plans[0]
    if (!plan) return null
    const rows = data.services
      .map(service => ({ service, price: priceOf(data, plan.id, service.id) }))
      .filter(row => row.price && row.price.savings > 0)
      .sort((a, b) => (b.price?.savings ?? 0) - (a.price?.savings ?? 0))
      .slice(0, 4)
    return rows.length > 0 ? { plan, rows } : null
  }, [data])
  if (!top) return null
  return (
    <Section tone={tone} labelledBy="economia-servicos-titulo" className="py-12 sm:py-16 lg:py-20">
      <SectionHeader
        id="economia-servicos-titulo"
        eyebrow="Serviços"
        title="Economize em cada atendimento"
        description={`Veja quanto você paga a menos com o plano ${top.plan.name}.`}
      />
      <Reveal>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {top.rows.map(({ service, price }) => (
            <li key={service.id} className="flex flex-col rounded-2xl bg-white p-5 ring-1 ring-border/70">
              <Stethoscope className="size-5 text-primary" aria-hidden="true" />
              <p className="mt-3 font-semibold text-foreground">{service.name}</p>
              <p className="mt-3 text-xs text-muted-foreground line-through">
                <span className="sr-only">Particular </span>
                {brl(service.privatePrice)}
              </p>
              <p className="text-2xl font-bold text-foreground">{price ? brl(price.memberPrice) : ''}</p>
              <p className="mt-1 text-sm font-semibold text-emerald-700">Economize {price ? brl(price.savings) : ''}</p>
            </li>
          ))}
        </ul>
        <div className="mt-8 text-center">
          <Button asChild variant="outline" className="h-11 rounded-full px-6 font-semibold">
            <Link href={`${paths.plans}#servicos`}>
              Ver a tabela completa
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </Reveal>
    </Section>
  )
}
