'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { CircleAlert, LoaderCircle, Save } from 'lucide-react'
import { toast } from 'sonner'
import {
  SERVICE_PRICE_SOURCE_LABELS,
  formatBRL,
  parseBRL,
  resolveMemberPrice,
  type PlanServicePriceInput,
  type PlanServicePrices,
} from '@annetec/contracts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { getPlanServicePricesAction, savePlanServicePricesAction } from '@/lib/actions/servicos-api'
import { cn } from '@/lib/utils'
import { LoadErrorBox } from '@/components/admin/planos/plan-ui'

type Item = PlanServicePrices['items'][number]
type Mode = 'discount' | 'price'
interface Draft {
  mode: Mode
  value: string
}

const FALHA = 'Não foi possível carregar a tabela de serviços.'

/** Valor digitado do desconto (aceita vírgula). */
function parsePercent(text: string): number | null {
  const raw = text.replace('%', '').trim().replace(',', '.')
  if (!raw) return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

function numberText(value: number): string {
  return String(value).replace('.', ',')
}

function draftFromItem(item: Item): Draft {
  const { override } = item
  if (override?.memberPrice !== null && override?.memberPrice !== undefined) {
    return { mode: 'price', value: numberText(override.memberPrice) }
  }
  if (override?.discountPercent !== null && override?.discountPercent !== undefined) {
    return { mode: 'discount', value: numberText(override.discountPercent) }
  }
  return { mode: 'discount', value: '' }
}

/** O que o rascunho representa: desconto %, preço fixo ou nada (sem exceção). */
function parseDraft(draft: Draft): { discountPercent: number | null; memberPrice: number | null; invalid: boolean } {
  if (!draft.value.trim()) return { discountPercent: null, memberPrice: null, invalid: false }
  if (draft.mode === 'price') {
    const memberPrice = parseBRL(draft.value)
    return { discountPercent: null, memberPrice, invalid: memberPrice === null }
  }
  const discountPercent = parsePercent(draft.value)
  return { discountPercent, memberPrice: null, invalid: discountPercent === null }
}

function sameAsOriginal(item: Item, draft: Draft): boolean {
  const original = draftFromItem(item)
  // Sem valor, o modo (% ou R$) não muda nada: continua "sem exceção".
  if (!original.value && !draft.value.trim()) return true
  return original.mode === draft.mode && original.value === draft.value
}

/**
 * Tabela "Preço por serviço" de um plano: particular x com o plano. `edit`
 * deixa definir exceção por serviço (desconto % OU preço fixo) e salva só as
 * linhas alteradas; `read` só mostra o resultado.
 *
 * `defaultDiscount` é o desconto padrão do plano; no formulário vem do campo
 * ainda não salvo, para a coluna "Com o plano" recalcular ao vivo.
 */
export function PlanServiceTable({
  slug,
  planId,
  defaultDiscount,
  mode = 'edit',
}: {
  slug: string
  planId: string
  defaultDiscount: number | null
  mode?: 'edit' | 'read'
}) {
  const [data, setData] = useState<PlanServicePrices | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    getPlanServicePricesAction(slug, planId)
      .then(result => {
        if (cancelled) return
        if (result.success) {
          setData(result.data)
          setError(null)
        } else setError(result.error)
      })
      .catch(() => {
        if (!cancelled) setError(FALHA)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug, planId, attempt])

  const items = useMemo(() => data?.items ?? [], [data])
  const draftOf = (item: Item): Draft => drafts[item.service.id] ?? draftFromItem(item)
  const changed = items.filter(item => !sameAsOriginal(item, draftOf(item)))
  const hasInvalid = changed.some(item => parseDraft(draftOf(item)).invalid)

  function setDraft(item: Item, patch: Partial<Draft>) {
    setDrafts(previous => ({ ...previous, [item.service.id]: { ...draftOf(item), ...patch } }))
    setRowErrors(previous => {
      if (!previous[item.service.id]) return previous
      const next = { ...previous }
      delete next[item.service.id]
      return next
    })
  }

  async function save() {
    if (saving || changed.length === 0) return
    const payload: PlanServicePriceInput[] = changed.map(item => {
      const parsed = parseDraft(draftOf(item))
      return { serviceId: item.service.id, discountPercent: parsed.discountPercent, memberPrice: parsed.memberPrice }
    })
    setSaving(true)
    setRowErrors({})
    const result = await savePlanServicePricesAction(slug, planId, payload)
    setSaving(false)
    if (!result.success) {
      const next: Record<string, string> = {}
      for (const [path, message] of Object.entries(result.fieldErrors ?? {})) {
        const match = /^items\.(\d+)\./.exec(path)
        const target = match ? changed[Number(match[1])] : undefined
        if (target) next[target.service.id] = message
      }
      setRowErrors(next)
      toast.error('Não foi possível salvar a tabela', { description: result.error })
      return
    }
    setData(result.data)
    setDrafts({})
    toast.success('Tabela de serviços salva')
  }

  if (loading && !data) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Carregando tabela de serviços">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    )
  }
  if (error && !data) return <LoadErrorBox message={error} onRetry={() => setAttempt(value => value + 1)} />

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border px-5 py-8 text-center">
        <p className="text-sm font-medium text-foreground">Nenhum serviço ativo no catálogo</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Cadastre os serviços com o preço particular para definir quanto cada plano paga.
        </p>
        <Button asChild variant="outline" size="sm" className="mt-3">
          <Link href={`/${slug}/admin/servicos`}>Abrir catálogo de serviços</Link>
        </Button>
      </div>
    )
  }

  const readOnly = mode === 'read'

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border border-border/60">
        <table className="w-full min-w-170 text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
              <th className="px-3 py-2.5 font-medium">Serviço</th>
              <th className="px-3 py-2.5 text-right font-medium">Particular</th>
              <th className="px-3 py-2.5 text-right font-medium">Desconto padrão</th>
              {!readOnly && <th className="px-3 py-2.5 font-medium">Exceção do plano</th>}
              <th className="px-3 py-2.5 text-right font-medium">Com o plano</th>
              <th className="px-3 py-2.5 text-right font-medium">Economia</th>
            </tr>
          </thead>
          <tbody>
            {items.map(item => {
              const draft = draftOf(item)
              const parsed = parseDraft(draft)
              const resolved = resolveMemberPrice({
                privatePrice: item.service.privatePrice,
                discountPercent: parsed.invalid ? null : parsed.discountPercent,
                memberPrice: parsed.invalid ? null : parsed.memberPrice,
                planDefaultDiscountPercent: defaultDiscount,
              })
              const rowError = rowErrors[item.service.id]
              const dirty = !sameAsOriginal(item, draft)
              return (
                <tr
                  key={item.service.id}
                  className={cn('border-b border-border/60 align-top last:border-0', dirty && 'bg-primary/5')}
                >
                  <td className="px-3 py-2.5">
                    <p className="font-medium text-foreground">{item.service.name}</p>
                    {item.service.specialty && <p className="text-xs text-muted-foreground">{item.service.specialty}</p>}
                    {rowError && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-destructive">
                        <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                        {rowError}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                    {formatBRL(item.service.privatePrice)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                    {defaultDiscount ? `${defaultDiscount}%` : '—'}
                  </td>
                  {!readOnly && (
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div
                          role="group"
                          aria-label={`Tipo de exceção de ${item.service.name}`}
                          className="inline-flex shrink-0 overflow-hidden rounded-md border border-border text-xs"
                        >
                          {(['discount', 'price'] as const).map(option => (
                            <button
                              key={option}
                              type="button"
                              aria-pressed={draft.mode === option}
                              onClick={() => draft.mode !== option && setDraft(item, { mode: option, value: '' })}
                              className={cn(
                                'px-2 py-1.5 font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/30',
                                draft.mode === option
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-background text-muted-foreground hover:bg-muted',
                              )}
                            >
                              {option === 'discount' ? '%' : 'R$'}
                            </button>
                          ))}
                        </div>
                        <Input
                          inputMode="decimal"
                          value={draft.value}
                          onChange={event => setDraft(item, { value: event.target.value })}
                          onKeyDown={event => {
                            // Dentro do formulário do plano, Enter não pode salvar o plano.
                            if (event.key === 'Enter') event.preventDefault()
                          }}
                          placeholder={draft.mode === 'discount' ? 'Usar padrão' : 'Preço fixo'}
                          aria-label={`${draft.mode === 'discount' ? 'Desconto (%)' : 'Preço fixo (R$)'} de ${item.service.name}`}
                          aria-invalid={parsed.invalid || rowError ? true : undefined}
                          className="h-9 w-32"
                        />
                      </div>
                    </td>
                  )}
                  <td className="px-3 py-2.5 text-right">
                    <p className="font-semibold tabular-nums text-foreground">{formatBRL(resolved.memberPrice)}</p>
                    <p className="text-[11px] text-muted-foreground">{SERVICE_PRICE_SOURCE_LABELS[resolved.source]}</p>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">
                    {resolved.savings > 0 ? formatBRL(resolved.savings) : '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            onClick={() => void save()}
            disabled={saving || changed.length === 0 || hasInvalid}
            className="gap-2"
          >
            {saving ? (
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-4" aria-hidden="true" />
            )}
            Salvar tabela
          </Button>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {hasInvalid
              ? 'Há valores inválidos nas exceções.'
              : changed.length > 0
                ? `${changed.length} ${changed.length === 1 ? 'serviço alterado' : 'serviços alterados'} · a tabela é salva à parte do plano.`
                : 'Deixe a exceção em branco para usar o desconto padrão do plano.'}
          </p>
        </div>
      )}
    </div>
  )
}
