'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { LoaderCircle, Pencil, Plus, Sparkles, Stethoscope, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { SUGGESTED_CLINIC_SERVICES, formatBRL, type TenantService } from '@annetec/contracts'
import { EmptyStateCard } from '@/components/dashboard/empty-state'
import { ConfirmDialog } from '@/components/dashboard/form-dialog'
import { PageHeader } from '@/components/dashboard/page-header'
import { SearchInput } from '@/components/dashboard/table-controls'
import { LoadErrorBox } from '@/components/admin/planos/plan-ui'
import { safeAction } from '@/components/contratar/hooks'
import { ServiceDialog } from '@/components/admin/servicos/service-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useTenant } from '@/contexts/tenant-context'
import {
  deleteServiceAction,
  getPublicServicesComparisonAction,
  listServicesAction,
  seedSuggestedServicesAction,
  updateServiceAction,
} from '@/lib/actions/servicos-api'

/** Quantos planos aparecem como chip por serviço; o resto vira "+N". */
const MAX_PLAN_CHIPS = 3

interface PlanPriceColumn {
  id: string
  name: string
  /** serviceId -> preço com o plano */
  prices: Map<string, number>
}

/**
 * Catálogo de serviços do clube: nome, especialidade, preço particular e
 * duração. O preço com plano de cada serviço é definido em cada plano; aqui só
 * aparece o resumo.
 */
export default function AdminServicosPage() {
  const { tenant } = useTenant()
  const slug = tenant?.slug ?? ''
  const isClinic = tenant?.segment === 'clinica'

  const [services, setServices] = useState<TenantService[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<TenantService | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleting, setDeleting] = useState<TenantService | null>(null)
  const [seedOpen, setSeedOpen] = useState(false)
  const [seeding, setSeeding] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [planColumns, setPlanColumns] = useState<PlanPriceColumn[]>([])
  const [priceVersion, setPriceVersion] = useState(0)

  const load = useCallback(async () => {
    if (!slug) return
    setLoading(true)
    const result = await safeAction(() => listServicesAction(slug))
    if (result.success) {
      setServices(result.data)
      setError(null)
    } else {
      setError(result.error)
    }
    setLoading(false)
  }, [slug])

  useEffect(() => {
    void load()
  }, [load])

  // Preço com plano: uma única chamada (serviços ativos x planos ativos). Falha aqui só esconde os chips.
  useEffect(() => {
    if (!slug) return
    let cancelled = false
    void safeAction(() => getPublicServicesComparisonAction(slug)).then(result => {
      if (cancelled) return
      if (!result.success) {
        setPlanColumns([])
        return
      }
      const { plans, prices } = result.data
      setPlanColumns(
        plans.map(plan => ({
          id: plan.id,
          name: plan.name,
          prices: new Map(prices.filter(price => price.planId === plan.id).map(price => [price.serviceId, price.memberPrice])),
        })),
      )
    })
    return () => {
      cancelled = true
    }
  }, [slug, priceVersion])

  const list = useMemo(
    () => [...(services ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'pt-BR')),
    [services],
  )
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return query ? list.filter(service => service.name.toLowerCase().includes(query)) : list
  }, [list, search])
  // O backend pula os nomes que já existem: só vale oferecer o que ainda falta.
  const pendingSuggestions = useMemo(() => {
    const names = new Set(list.map(service => service.name.trim().toLocaleLowerCase('pt-BR')))
    return SUGGESTED_CLINIC_SERVICES.filter(item => !names.has(item.name.trim().toLocaleLowerCase('pt-BR')))
  }, [list])
  const nextSortOrder = list.reduce((max, service) => Math.max(max, service.sortOrder), -1) + 1

  function openCreate() {
    setEditing(null)
    setDialogOpen(true)
  }

  function openEdit(service: TenantService) {
    setEditing(service)
    setDialogOpen(true)
  }

  function onSaved(saved: TenantService) {
    setServices(previous => {
      const rest = (previous ?? []).filter(service => service.id !== saved.id)
      return [...rest, saved]
    })
    setPriceVersion(version => version + 1)
  }

  async function toggleActive(service: TenantService) {
    setTogglingId(service.id)
    const result = await updateServiceAction(slug, service.id, { active: !service.active })
    setTogglingId(null)
    if (!result.success) {
      toast.error('Não foi possível alterar o serviço', { description: result.error })
      return
    }
    onSaved(result.data)
  }

  async function confirmDelete() {
    if (!deleting) return
    const target = deleting
    const result = await deleteServiceAction(slug, target.id)
    if (!result.success) {
      toast.error('Não foi possível excluir o serviço', { description: result.error })
      return
    }
    setServices(previous => (previous ?? []).filter(service => service.id !== target.id))
    setPriceVersion(version => version + 1)
    toast.success('Serviço excluído', { description: target.name })
  }

  async function seed() {
    setSeeding(true)
    const result = await seedSuggestedServicesAction(slug)
    setSeeding(false)
    if (!result.success) {
      toast.error('Não foi possível preencher o catálogo', { description: result.error })
      return
    }
    setServices(result.data.services)
    setPriceVersion(version => version + 1)
    setSeedOpen(false)
    const { created, skipped } = result.data
    toast.success(created === 1 ? '1 serviço criado' : `${created} serviços criados`, {
      description: skipped > 0 ? `${skipped} já existiam e foram mantidos.` : 'Ajuste os preços ao que o clube pratica.',
    })
  }

  const empty = !loading && !error && list.length === 0

  const seedButton = (primary: boolean) => (
    <Button type="button" variant={primary ? 'default' : 'outline'} className="gap-2" onClick={() => setSeedOpen(true)}>
      <Sparkles className="size-4" aria-hidden="true" />
      Preencher catálogo sugerido
    </Button>
  )

  return (
    <div className="space-y-6">
      <PageHeader
        title="Serviços"
        description="O que o clube oferece, com o preço particular. Cada plano define quanto o associado paga."
      >
        {!empty && !loading && !error && pendingSuggestions.length > 0 && seedButton(false)}
        <Button type="button" className="h-11 gap-2 px-5" onClick={openCreate}>
          <Plus className="size-4" aria-hidden="true" />
          Novo serviço
        </Button>
      </PageHeader>

      {error && !services ? (
        <LoadErrorBox message={error} onRetry={() => void load()} />
      ) : loading && !services ? (
        <div className="space-y-3" aria-busy="true" aria-label="Carregando serviços">
          <Skeleton className="h-14 rounded-xl" />
          <Skeleton className="h-14 rounded-xl" />
          <Skeleton className="h-14 rounded-xl" />
        </div>
      ) : empty ? (
        <EmptyStateCard
          icon={Stethoscope}
          title="Nenhum serviço cadastrado"
          description={
            isClinic
              ? 'Comece pelo catálogo sugerido, com 16 serviços comuns de clínica, e ajuste os preços. Ou cadastre um por um.'
              : 'Cadastre os serviços com o preço particular para mostrar quanto o associado economiza com cada plano.'
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {seedButton(isClinic)}
              <Button type="button" variant={isClinic ? 'outline' : 'default'} className="gap-2" onClick={openCreate}>
                <Plus className="size-4" aria-hidden="true" />
                Cadastrar serviço
              </Button>
            </div>
          }
        />
      ) : (
        <section aria-label="Catálogo de serviços" className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SearchInput value={search} onChange={setSearch} placeholder="Buscar serviço por nome" />
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {search.trim()
                ? `${visible.length} de ${list.length} ${list.length === 1 ? 'serviço' : 'serviços'}`
                : `${list.length} ${list.length === 1 ? 'serviço' : 'serviços'} · ${list.filter(item => item.active).length} ativos`}
            </p>
          </div>

          {visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center">
              <p className="font-medium text-foreground">Nenhum serviço com esse nome</p>
              <Button variant="link" onClick={() => setSearch('')} className="mt-1">
                Limpar busca
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border/60 bg-card">
              <table className="w-full min-w-190 text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs font-medium text-muted-foreground">
                    <th className="px-4 py-3 font-medium">Serviço</th>
                    <th className="px-4 py-3 text-right font-medium">Particular</th>
                    <th className="px-4 py-3 font-medium">Preço com plano</th>
                    <th className="px-4 py-3 text-right font-medium">Duração</th>
                    <th className="px-4 py-3 font-medium">Situação</th>
                    <th className="px-4 py-3">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(service => (
                    <tr key={service.id} className="border-b border-border/60 last:border-0">
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{service.name}</p>
                        {service.specialty && <p className="text-xs text-muted-foreground">{service.specialty}</p>}
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums text-foreground">
                        {formatBRL(service.privatePrice)}
                      </td>
                      <td className="px-4 py-3">
                        <PlanChips service={service} columns={planColumns} />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">
                        {service.durationMinutes ? `${service.durationMinutes} min` : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void toggleActive(service)}
                          disabled={togglingId === service.id}
                          title={service.active ? 'Clique para inativar' : 'Clique para ativar'}
                          className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                        >
                          {togglingId === service.id ? (
                            <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-label="Salvando" />
                          ) : (
                            <Badge variant={service.active ? 'secondary' : 'outline'}>
                              {service.active ? 'Ativo' : 'Inativo'}
                            </Badge>
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => openEdit(service)}
                            aria-label={`Editar ${service.name}`}
                            title="Editar"
                          >
                            <Pencil className="size-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => setDeleting(service)}
                            aria-label={`Excluir ${service.name}`}
                            title="Excluir"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <ServiceDialog
        slug={slug}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        service={editing}
        nextSortOrder={nextSortOrder}
        onSaved={onSaved}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={open => {
          if (!open) setDeleting(null)
        }}
        title={deleting ? `Excluir "${deleting.name}"?` : 'Excluir serviço'}
        description="O serviço some do catálogo e os preços definidos para ele em cada plano também. Para só tirar da vitrine, inative em vez de excluir."
        onConfirm={confirmDelete}
      />

      <Dialog open={seedOpen} onOpenChange={open => !seeding && setSeedOpen(open)}>
        <DialogContent className="sm:max-w-160">
          <DialogHeader>
            <DialogTitle>Preencher catálogo sugerido</DialogTitle>
            <DialogDescription>
              Cria os {pendingSuggestions.length} serviços abaixo. Os que já existem com o mesmo nome são
              mantidos. Os preços são só um ponto de partida: ajuste depois.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-[50vh] divide-y divide-border/60 overflow-y-auto rounded-lg border border-border/60 text-sm">
            {pendingSuggestions.map(item => (
              <li key={item.name} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-foreground">{item.name}</span>
                  <span className="block text-xs text-muted-foreground">{item.specialty}</span>
                </span>
                <span className="shrink-0 text-right tabular-nums text-muted-foreground">
                  {formatBRL(item.privatePrice)}
                  {item.durationMinutes ? ` · ${item.durationMinutes} min` : ''}
                </span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={seeding} onClick={() => setSeedOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" className="gap-2" disabled={seeding} onClick={() => void seed()}>
              {seeding && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
              Criar {pendingSuggestions.length} serviços
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Chips "Plano: R$ valor" dos 3 primeiros planos e "+N" para o resto. */
function PlanChips({ service, columns }: { service: TenantService; columns: PlanPriceColumn[] }) {
  if (!service.active) return <span className="text-xs text-muted-foreground">Serviço inativo</span>
  const entries = columns.flatMap(column => {
    const price = column.prices.get(service.id)
    return price === undefined ? [] : [{ id: column.id, name: column.name, price }]
  })
  if (entries.length === 0) return <span className="text-xs text-muted-foreground">—</span>
  const shown = entries.slice(0, MAX_PLAN_CHIPS)
  const rest = entries.length - shown.length
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map(entry => (
        <span
          key={entry.id}
          className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-foreground"
        >
          <span className="max-w-24 truncate text-muted-foreground">{entry.name}</span>
          <span className="font-medium tabular-nums">{formatBRL(entry.price)}</span>
        </span>
      ))}
      {rest > 0 && (
        <span
          className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
          title={entries
            .slice(MAX_PLAN_CHIPS)
            .map(entry => `${entry.name}: ${formatBRL(entry.price)}`)
            .join(' · ')}
        >
          +{rest}
        </span>
      )}
    </div>
  )
}
