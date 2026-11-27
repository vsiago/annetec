'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Check, Expand, Loader2, Search } from 'lucide-react'
import type { PublicTenantService, VendasPlanoBalcao } from '@annetec/contracts'
import { safeAction } from '@/components/contratar/hooks'
import { balcaoSimularAction } from '@/lib/actions/vendas-balcao-api'
import { cn } from '@/lib/utils'
import { AcaoPrincipal } from '../ui/acao-principal'
import { formatarMoeda } from '../ui/mascaras'
import { SimuladorEconomia, type PlanoSimulavel, type ResultadoSimulacao } from '../ui/simulador-economia'
import { FOCUS_RING } from '../ui/tokens'
import { BotaoTexto, Campo } from './campo'
import { ComparativoServicos } from './comparativo-tabela'
import { useBalcao } from './contexto'
import type { SimulacaoServico } from './rascunho'
import type { EstadoComparativo } from './use-comparativo'

const SUGESTOES = ['Consulta', 'Exame', 'Procedimento']

export function PassoOferta({
  planos,
  erroPlanos,
  recarregarPlanos,
  servico,
  aoMudarServico,
  valor,
  aoMudarValor,
  planoId,
  servicoId,
  simulacao,
  aoSimular,
  aoEscolherServico,
  comparativo,
  erros,
  aoEscolher,
  aoSeguirSemPlano,
}: {
  planos: VendasPlanoBalcao[] | null
  erroPlanos: string | null
  recarregarPlanos: () => void
  servico: string
  aoMudarServico: (s: string) => void
  valor: number
  aoMudarValor: (v: number) => void
  planoId: string | null
  /** Serviço do catálogo escolhido (`null` = digitado à mão). */
  servicoId: string | null
  /** Cálculo do servidor guardado no rascunho; só vale para o `servicoId` a que pertence. */
  simulacao: SimulacaoServico | null
  aoSimular: (s: SimulacaoServico) => void
  /** `null` = "Outro serviço (digitar)": o atendimento limpa o serviço do catálogo. */
  aoEscolherServico: (servico: PublicTenantService | null) => void
  comparativo: EstadoComparativo
  erros: Record<string, string>
  aoEscolher: (plano: PlanoSimulavel, valor: number) => void
  aoSeguirSemPlano: () => void
}) {
  const { slug } = useBalcao()
  const campoServico = useRef<HTMLInputElement>(null)
  const [aviso, setAviso] = useState(false)
  const [busca, setBusca] = useState('')
  const catalogo = useMemo(() => comparativo.dados?.services ?? [], [comparativo.dados])
  const temCatalogo = catalogo.length > 0
  const [manual, setManual] = useState(() => servicoId === null && servico.trim().length > 0)
  const usaCatalogo = temCatalogo && !manual
  const servicoEscolhido = catalogo.find(c => c.id === servicoId)
  const [carregandoCalculo, setCarregandoCalculo] = useState(false)
  const [erroCalculo, setErroCalculo] = useState<string | null>(null)
  const [tentativa, setTentativa] = useState(0)
  const aoSimularRef = useRef(aoSimular)
  aoSimularRef.current = aoSimular
  /** O serviço do catálogo está de fato em uso: o preço de cada plano vem do servidor. */
  const comServicoDoCatalogo = usaCatalogo && Boolean(servicoEscolhido)
  const calculos: Record<string, ResultadoSimulacao> | undefined =
    simulacao && simulacao.servicoId === servicoId
      ? Object.fromEntries(
          Object.entries(simulacao.porPlano).map(([id, x]) => [
            id,
            { valorComPlano: x.valorComPlano, economiaNaConsulta: x.economiaNaConsulta, consultasParaCompensar: x.consultasParaCompensar },
          ]),
        )
      : undefined
  const vendaveis: PlanoSimulavel[] = (planos ?? [])
    .filter(p => p.vendavel)
    .map(p => ({ id: p.id, nome: p.nome, precoMensal: p.precoMensal, descontoPercentual: p.descontoPercentual, adesao: p.adesao }))
  const escolhido = planos?.find(p => p.id === planoId)

  // Com serviço do catálogo, o servidor devolve o preço de cada plano (preço fixo ou desconto do serviço).
  useEffect(() => {
    let vivo = true
    setErroCalculo(null)
    if (!servicoId) {
      setCarregandoCalculo(false)
      return
    }
    setCarregandoCalculo(true)
    void safeAction(() => balcaoSimularAction(slug, { servicoId })).then(res => {
      if (!vivo) return
      setCarregandoCalculo(false)
      if (!res.success) {
        setErroCalculo(res.error)
        return
      }
      aoSimularRef.current({ servicoId, porPlano: Object.fromEntries(res.data.map(x => [x.planoId, x])) })
    })
    return () => {
      vivo = false
    }
  }, [slug, servicoId, tentativa])

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    if (!q) return catalogo
    return catalogo.filter(c => `${c.name} ${c.specialty ?? ''}`.toLowerCase().includes(q))
  }, [catalogo, busca])

  const planoMini =
    comparativo.dados?.plans.find(p => p.id === planoId) ?? comparativo.dados?.plans.find(p => vendaveis.some(v => v.id === p.id))

  function escolher(plano: PlanoSimulavel, v: number) {
    if (usaCatalogo && !servicoEscolhido) {
      setAviso(true)
      return
    }
    if (servico.trim().length < 2) {
      campoServico.current?.focus()
      setAviso(true)
      return
    }
    aoEscolher(plano, v)
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-bold text-foreground">Qual serviço e quanto custa hoje?</h1>
        <p className="m-0 text-base text-muted-foreground">Mostre à pessoa quanto ela economiza com cada plano.</p>
      </div>

      {usaCatalogo ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-base font-semibold text-foreground">Serviço</p>
          <div className="flex items-center gap-2 rounded-2xl border border-border bg-white px-4 focus-within:ring-2 focus-within:ring-[var(--vr-accent,#1E2A4A)]">
            <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              aria-label="Buscar serviço pelo nome"
              autoComplete="off"
              placeholder="Buscar serviço"
              value={busca}
              onChange={e => setBusca(e.target.value)}
              className="min-h-14 w-full min-w-0 bg-transparent text-lg outline-none placeholder:text-[#98A2B3]"
            />
          </div>
          <ul role="radiogroup" aria-label="Serviços do clube" className="m-0 flex max-h-72 list-none flex-col gap-2 overflow-y-auto p-0">
            {filtrados.map(c => {
              const ativo = c.id === servicoId
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={ativo}
                    onClick={() => {
                      setAviso(false)
                      aoEscolherServico(c)
                    }}
                    className={cn(
                      'flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border-2 px-4 py-2 text-left',
                      ativo ? 'border-[var(--vr-accent,#1E2A4A)] bg-[#F5F8FC]' : 'border-border bg-white',
                      FOCUS_RING,
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-base font-semibold text-foreground">{c.name}</span>
                      {c.specialty ? <span className="block truncate text-sm text-muted-foreground">{c.specialty}</span> : null}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 text-base font-semibold tabular-nums text-foreground">
                      {formatarMoeda(c.privatePrice)}
                      {ativo ? <Check className="size-5 text-[#067647]" aria-hidden="true" /> : null}
                    </span>
                  </button>
                </li>
              )
            })}
            {filtrados.length === 0 ? <li className="px-1 py-2 text-sm text-muted-foreground">Nenhum serviço com esse nome.</li> : null}
          </ul>
          {erros.servico || (aviso && !servicoEscolhido) ? (
            <p role="alert" className="m-0 text-sm font-medium text-[#B42318]">
              {erros.servico || 'Escolha o serviço antes de escolher o plano.'}
            </p>
          ) : null}
          <BotaoTexto
            onClick={() => {
              setManual(true)
              setAviso(false)
              aoEscolherServico(null)
            }}
            className="self-start px-0"
          >
            Outro serviço (digitar)
          </BotaoTexto>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Campo
            rotulo="Serviço"
            inputRef={campoServico}
            autoComplete="off"
            placeholder="Ex.: Consulta cardiologia"
            value={servico}
            onChange={e => aoMudarServico(e.target.value)}
            erro={erros.servico}
          />
          {aviso && servico.trim().length < 2 ? (
            <p role="alert" className="m-0 text-sm font-medium text-[#B42318]">
              Informe o serviço antes de escolher o plano.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Sugestões de serviço">
            {SUGESTOES.map(s => (
              <button
                key={s}
                type="button"
                aria-pressed={servico.trim().toLowerCase() === s.toLowerCase()}
                onClick={() => {
                  aoMudarServico(s)
                }}
                className={cn(
                  'min-h-12 rounded-full border px-5 text-base font-semibold',
                  servico.trim().toLowerCase() === s.toLowerCase()
                    ? 'border-[var(--vr-accent,#1E2A4A)] bg-[#E5EDF5] text-[#1E2A4A]'
                    : 'border-border bg-white text-foreground',
                  FOCUS_RING,
                )}
              >
                {s}
              </button>
            ))}
          </div>
          {temCatalogo ? (
            <BotaoTexto onClick={() => setManual(false)} className="self-start px-0">
              Escolher do catálogo de serviços
            </BotaoTexto>
          ) : null}
        </div>
      )}

      {escolhido ? (
        <p role="status" className="m-0 rounded-xl bg-[#E3F6EA] px-4 py-3 text-sm font-medium text-[#067647]">
          Plano escolhido: {escolhido.nome}. Escolha outro abaixo para trocar.
        </p>
      ) : null}
      {erros.planoId ? (
        <p role="alert" className="m-0 text-sm font-medium text-[#B42318]">{erros.planoId}</p>
      ) : null}
      {erros.valorTabela ? (
        <p role="alert" className="m-0 text-sm font-medium text-[#B42318]">{erros.valorTabela}</p>
      ) : null}

      {planos === null && !erroPlanos ? (
        <p role="status" className="m-0 flex items-center gap-2 text-base text-muted-foreground">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" /> Carregando planos…
        </p>
      ) : erroPlanos ? (
        <div role="alert" className="flex flex-col gap-3 rounded-2xl bg-[#FEF3F2] p-4 text-[#B42318]">
          <p className="m-0 text-base">{erroPlanos}</p>
          <AcaoPrincipal tamanho="lg" variante="secundaria" onClick={recarregarPlanos}>Tentar de novo</AcaoPrincipal>
        </div>
      ) : comServicoDoCatalogo && erroCalculo ? (
        <div role="alert" className="flex flex-col gap-3 rounded-2xl bg-[#FEF3F2] p-4 text-[#B42318]">
          <p className="m-0 text-base">{erroCalculo}</p>
          <AcaoPrincipal tamanho="lg" variante="secundaria" onClick={() => setTentativa(t => t + 1)}>Tentar de novo</AcaoPrincipal>
        </div>
      ) : comServicoDoCatalogo && (carregandoCalculo || !calculos) ? (
        <p role="status" className="m-0 flex items-center gap-2 text-base text-muted-foreground">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" /> Calculando o preço de cada plano…
        </p>
      ) : (
        <SimuladorEconomia
          planos={vendaveis}
          valorInicial={valor}
          aoMudarValor={aoMudarValor}
          aoEscolher={escolher}
          planoSelecionadoId={planoId}
          valorFixo={usaCatalogo ? (servicoEscolhido?.privatePrice ?? 0) : undefined}
          calculos={comServicoDoCatalogo ? calculos : undefined}
        />
      )}

      {temCatalogo && planoMini && comparativo.dados ? (
        <section aria-labelledby="mini-comparativo" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="mini-comparativo" className="m-0 text-lg font-bold text-foreground">
              Todos os serviços com o plano {planoMini.name}
            </h2>
            <Link
              href={`/${slug}/balcao/comparativo`}
              className={cn('inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[var(--vr-accent,#1E2A4A)] underline', FOCUS_RING)}
            >
              <Expand className="size-4" aria-hidden="true" /> Abrir comparativo em tela cheia
            </Link>
          </div>
          <ComparativoServicos comparacao={comparativo.dados} planoId={planoMini.id} compacto servicoDestaqueId={servicoId} />
        </section>
      ) : null}

      <BotaoTexto onClick={aoSeguirSemPlano}>Seguir sem escolher plano</BotaoTexto>
    </div>
  )
}
