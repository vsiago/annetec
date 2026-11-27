'use client'

import { BadgePercent } from 'lucide-react'
import type { ResolvedServicePrice, ServicesComparison, ServicesComparisonPlan, PublicTenantService } from '@annetec/contracts'
import { cn } from '@/lib/utils'
import { simularEconomia } from '../ui/simulador-economia'
import { ValorMoeda } from '../ui/valor-moeda'

export type LinhaComparativo = { servico: PublicTenantService; preco: ResolvedServicePrice }

/**
 * Linhas do plano na ordem do catálogo (`sortOrder`, depois nome), que é a ordem
 * que o admin escolheu e onde a atendente espera achar cada serviço.
 */
export function linhasDoPlano(comparacao: ServicesComparison, planoId: string): LinhaComparativo[] {
  const precos = new Map(comparacao.prices.filter(p => p.planId === planoId).map(p => [p.serviceId, p]))
  return comparacao.services
    .map(servico => ({ servico, preco: precos.get(servico.id) }))
    .filter((l): l is LinhaComparativo => Boolean(l.preco))
    .sort((a, b) => a.servico.sortOrder - b.servico.sortOrder || a.servico.name.localeCompare(b.servico.name, 'pt-BR'))
}

/**
 * Rodapé do plano. A economia média é ponderada (total economizado / total
 * particular) e o "se paga em N" reaproveita `simularEconomia` com o atendimento
 * médio, em vez de repetir a fórmula.
 */
export function resumoDoPlano(linhas: LinhaComparativo[], plano: Pick<ServicesComparisonPlan, 'priceMonthly'>) {
  const particular = linhas.reduce((s, l) => s + l.preco.privatePrice, 0)
  const economia = linhas.reduce((s, l) => s + l.preco.savings, 0)
  const n = linhas.length
  const percentualMedio = particular > 0 ? Math.round((economia / particular) * 1000) / 10 : 0
  const calc = simularEconomia(n > 0 ? particular / n : 0, { precoMensal: plano.priceMonthly, descontoPercentual: percentualMedio })
  return { percentualMedio, economiaMedia: n > 0 ? economia / n : 0, atendimentosParaCompensar: calc.consultasParaCompensar }
}

export const formatarPercentual = (n: number): string => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} %`

export function PrecoEspecial() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3DC] px-2 py-0.5 text-[11px] font-semibold text-[#B54708]">
      <BadgePercent className="size-3.5" aria-hidden="true" /> Preço especial
    </span>
  )
}

/**
 * Tabela "Serviço | Particular | Com o plano | Você economiza" de um plano.
 * `compacto` reduz tipografia e espaçamento (mini-comparativo no atendimento);
 * o padrão é a versão grande, para virar para o cliente.
 */
export function ComparativoServicos({
  comparacao,
  planoId,
  compacto = false,
  servicoDestaqueId,
  className,
}: {
  comparacao: ServicesComparison
  planoId: string
  compacto?: boolean
  servicoDestaqueId?: string | null
  className?: string
}) {
  const linhas = linhasDoPlano(comparacao, planoId)
  const grade = 'grid gap-x-3 sm:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_10rem]'
  return (
    <div className={cn('flex flex-col overflow-hidden rounded-2xl border border-border bg-white', className)}>
      <div
        className={cn(grade, 'max-sm:hidden border-b border-border bg-[#F8F9FB] px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground')}
        aria-hidden="true"
      >
        <span>Serviço</span>
        <span className="text-right">Particular</span>
        <span className="text-right">Com o plano</span>
        <span className="text-right">Você economiza</span>
      </div>
      <ul className="m-0 flex list-none flex-col p-0">
        {linhas.map(({ servico, preco }) => {
          const especial = preco.source === 'member_price' || preco.source === 'discount_percent'
          return (
            <li
              key={servico.id}
              className={cn(
                grade,
                'items-center gap-y-2 border-b border-border px-4 last:border-b-0',
                compacto ? 'py-3' : 'py-4',
                servicoDestaqueId === servico.id && 'bg-[#F5F8FC]',
              )}
            >
              <div className="min-w-0">
                <p className={cn('m-0 font-semibold leading-snug text-foreground', compacto ? 'text-base' : 'text-lg sm:text-xl')}>{servico.name}</p>
                <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                  {servico.specialty ?? null}
                  {especial ? <PrecoEspecial /> : null}
                </p>
              </div>
              <div className="grid grid-cols-3 items-baseline gap-2 sm:contents">
                <p className="m-0 flex flex-col text-left sm:block sm:text-right">
                  <span className="text-xs text-muted-foreground sm:hidden">Particular</span>
                  <ValorMoeda
                    valor={preco.privatePrice}
                    compacto="nunca"
                    className={cn('text-muted-foreground line-through decoration-[#98A2B3]', compacto ? 'text-base' : 'text-lg')}
                  />
                </p>
                <p className="m-0 flex flex-col text-left sm:block sm:text-right">
                  <span className="text-xs text-muted-foreground sm:hidden">Com o plano</span>
                  <ValorMoeda valor={preco.memberPrice} compacto="nunca" className={cn('font-bold text-foreground', compacto ? 'text-lg' : 'text-2xl')} />
                </p>
                <p className="m-0 flex flex-col text-left sm:block sm:text-right">
                  <span className="text-xs text-muted-foreground sm:hidden">Você economiza</span>
                  {preco.savings > 0 ? (
                    <span className="inline-flex flex-col gap-0.5 sm:items-end">
                      <ValorMoeda valor={preco.savings} compacto="nunca" className={cn('font-bold text-[#067647]', compacto ? 'text-base' : 'text-xl')} />
                      <span className="w-fit rounded-full bg-[#E3F6EA] px-2 py-0.5 text-xs font-semibold text-[#067647]">
                        −{formatarPercentual(preco.discountPercent)}
                      </span>
                    </span>
                  ) : (
                    <span className="text-sm text-muted-foreground">Sem desconto</span>
                  )}
                </p>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
