'use client'

import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, CreditCard, Expand, Gift, Loader2, Minimize2, Smartphone, Users, Wallet } from 'lucide-react'
import type { ServicesComparison, ServicesComparisonPlan } from '@annetec/contracts'
import { safeAction } from '@/components/contratar/hooks'
import { useAuth } from '@/contexts/auth-context'
import { useTenant } from '@/contexts/tenant-context'
import { listPublicBenefitsAction } from '@/lib/actions/tenant-public-api'
import { cn } from '@/lib/utils'
import { AcaoPrincipal } from '../ui/acao-principal'
import { EstadoVazio } from '../ui/estado-vazio'
import { formatarMoeda } from '../ui/mascaras'
import { FOCUS_RING } from '../ui/tokens'
import { ValorMoeda } from '../ui/valor-moeda'
import { ComparativoServicos, formatarPercentual, linhasDoPlano, resumoDoPlano } from './comparativo-tabela'
import { useBalcao } from './contexto'
import { useComparativo } from './use-comparativo'

const ACESSO_APP = [
  { Icone: CreditCard, texto: 'Carteirinha digital no celular' },
  { Icone: Wallet, texto: 'Faturas e pagamentos' },
  { Icone: Users, texto: 'Dependentes' },
  { Icone: Gift, texto: 'Rede e benefícios' },
] as const

function planoInicial(planos: ServicesComparisonPlan[]): string | null {
  return (planos.find(p => p.highlight) ?? planos[0])?.id ?? null
}

function AcessoApp({ slug }: { slug: string }) {
  const [origem, setOrigem] = useState('')
  useEffect(() => setOrigem(window.location.origin), [])
  return (
    <section aria-labelledby="acesso-app" className="flex flex-col gap-3 rounded-2xl border border-border bg-white p-5">
      <h2 id="acesso-app" className="m-0 flex items-center gap-2 text-xl font-bold text-foreground">
        <Smartphone className="size-6" aria-hidden="true" /> Acesso ao app do associado
      </h2>
      <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2">
        {ACESSO_APP.map(({ Icone, texto }) => (
          <li key={texto} className="flex items-center gap-2 text-base text-foreground">
            <Icone className="size-5 shrink-0 text-[var(--vr-accent,#1E2A4A)]" aria-hidden="true" /> {texto}
          </li>
        ))}
      </ul>
      <p className="m-0 text-sm text-muted-foreground">
        Depois do cadastro, o cliente entra em <span className="font-semibold text-foreground">{origem}/{slug}/login</span> só com o CPF e o
        e-mail, sem senha.
      </p>
    </section>
  )
}

type BeneficioResumo = { id: string; name: string; discount?: number | null }

function OutrosBeneficios({ plano, beneficios }: { plano: ServicesComparisonPlan; beneficios: BeneficioResumo[] }) {
  const itens = [
    ...plano.features,
    ...beneficios.map(b => (b.discount && b.discount > 0 ? `${b.name}: ${b.discount} % de desconto` : b.name)),
  ]
  const unicos = [...new Set(itens.map(i => i.trim()).filter(Boolean))]
  if (unicos.length === 0) return null
  return (
    <section aria-labelledby="outros-beneficios" className="flex flex-col gap-3 rounded-2xl border border-border bg-white p-5">
      <h2 id="outros-beneficios" className="m-0 text-xl font-bold text-foreground">Outros benefícios inclusos</h2>
      <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2">
        {unicos.map(t => (
          <li key={t} className="flex items-start gap-2 text-base text-foreground">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[#067647]" aria-hidden="true" /> {t}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Conteudo({
  comparacao,
  clube,
  slug,
  beneficios,
  planoId,
  aoMudarPlano,
  telaCheia,
  aoAlternarTelaCheia,
}: {
  comparacao: ServicesComparison
  clube: string
  slug: string
  beneficios: BeneficioResumo[]
  planoId: string | null
  aoMudarPlano: (id: string) => void
  telaCheia: boolean
  aoAlternarTelaCheia: () => void
}) {
  const plano = comparacao.plans.find(p => p.id === planoId) ?? comparacao.plans[0]
  const linhas = useMemo(() => (plano ? linhasDoPlano(comparacao, plano.id) : []), [comparacao, plano])
  const resumo = plano ? resumoDoPlano(linhas, plano) : null

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 text-base font-semibold text-muted-foreground">{clube}</p>
          <h1 className="m-0 text-3xl font-bold leading-tight text-foreground sm:text-4xl">
            Quanto você economiza com o {plano?.name ?? 'plano'}
          </h1>
        </div>
        <button
          type="button"
          onClick={aoAlternarTelaCheia}
          className={cn('inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-white px-3 text-sm font-semibold text-foreground hover:bg-[#F2F4F7]', FOCUS_RING)}
        >
          {telaCheia ? <Minimize2 className="size-4" aria-hidden="true" /> : <Expand className="size-4" aria-hidden="true" />}
          <span className="max-sm:sr-only">{telaCheia ? 'Sair da tela cheia' : 'Modo apresentação'}</span>
        </button>
      </div>

      {comparacao.plans.length > 1 ? (
        <div role="radiogroup" aria-label="Plano" className="flex flex-wrap gap-2">
          {comparacao.plans.map(p => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={p.id === plano?.id}
              onClick={() => aoMudarPlano(p.id)}
              className={cn(
                'min-h-12 rounded-full border-2 px-5 text-base font-semibold',
                p.id === plano?.id ? 'border-[var(--vr-accent,#1E2A4A)] bg-[#E5EDF5] text-[#1E2A4A]' : 'border-border bg-white text-foreground',
                FOCUS_RING,
              )}
            >
              {p.name}
              {p.highlight ? <span className="ml-2 text-xs font-medium text-muted-foreground">mais escolhido</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      {plano ? (
        <>
          {plano.tagline ? <p className="m-0 text-lg text-muted-foreground">{plano.tagline}</p> : null}
          <ComparativoServicos comparacao={comparacao} planoId={plano.id} />

          {resumo ? (
            <section aria-label="Resumo do plano" className="grid grid-cols-1 gap-3 rounded-2xl bg-[#1E2A4A] p-5 text-white sm:grid-cols-3">
              <div>
                <p className="m-0 text-sm opacity-80">Mensalidade</p>
                <p className="m-0 text-3xl font-bold"><ValorMoeda valor={plano.priceMonthly} compacto="nunca" /></p>
              </div>
              <div>
                <p className="m-0 text-sm opacity-80">Economia média</p>
                <p className="m-0 text-3xl font-bold tabular-nums">{formatarPercentual(resumo.percentualMedio)}</p>
              </div>
              <div>
                <p className="m-0 text-sm opacity-80">Plano se paga</p>
                <p className="m-0 text-xl font-bold leading-snug">
                  {resumo.atendimentosParaCompensar === null
                    ? 'Sem economia nos serviços'
                    : resumo.atendimentosParaCompensar === 1
                      ? 'Já no 1º atendimento'
                      : `Em ${resumo.atendimentosParaCompensar} atendimentos`}
                </p>
                {resumo.economiaMedia > 0 ? (
                  <p className="m-0 text-sm opacity-80">Economia média de {formatarMoeda(resumo.economiaMedia)} por atendimento</p>
                ) : null}
              </div>
            </section>
          ) : null}

          <OutrosBeneficios plano={plano} beneficios={beneficios} />
          <AcessoApp slug={slug} />

          <AcaoPrincipal tamanho="xl" bloco href={`/${slug}/balcao?planoId=${encodeURIComponent(plano.id)}`}>
            Cadastrar cliente com este plano
          </AcaoPrincipal>
        </>
      ) : null}
    </div>
  )
}

export function ComparativoPagina() {
  const { slug } = useBalcao()
  const { tenant } = useTenant()
  const { user } = useAuth()
  const estado = useComparativo(slug)
  const [beneficios, setBeneficios] = useState<BeneficioResumo[]>([])
  const [telaCheia, setTelaCheia] = useState(false)
  const [planoId, setPlanoId] = useState<string | null>(null)
  const ehAdmin = user?.role === 'admin'
  const clube = tenant?.name ?? 'Seu clube'

  useEffect(() => {
    let vivo = true
    // Falha ou exceção só deixam "Outros benefícios" de fora; a tabela de serviços não depende disso.
    void safeAction(() => listPublicBenefitsAction(slug)).then(r => {
      if (vivo && r.success) setBeneficios(r.data)
    })
    return () => {
      vivo = false
    }
  }, [slug])

  useEffect(() => {
    if (!telaCheia) return
    const fechar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTelaCheia(false)
    }
    window.addEventListener('keydown', fechar)
    return () => window.removeEventListener('keydown', fechar)
  }, [telaCheia])

  if (estado.carregando && !estado.dados) {
    return (
      <p role="status" className="m-0 flex items-center gap-2 py-10 text-base text-muted-foreground">
        <Loader2 className="size-5 animate-spin" aria-hidden="true" /> Carregando o comparativo…
      </p>
    )
  }
  if (estado.erro || !estado.dados) {
    return (
      <EstadoVazio
        moldura
        ilustracao="busca"
        titulo="Não foi possível carregar o comparativo"
        descricao={estado.erro ?? 'Tente de novo em instantes.'}
        acao={<AcaoPrincipal tamanho="lg" onClick={estado.recarregar}>Tentar de novo</AcaoPrincipal>}
      />
    )
  }
  const dados = estado.dados
  if (dados.services.length === 0 || dados.plans.length === 0) {
    const semServicos = dados.services.length === 0
    return (
      <EstadoVazio
        moldura
        ilustracao="carteira"
        titulo={semServicos ? 'O clube ainda não cadastrou serviços' : 'O clube ainda não tem planos ativos'}
        descricao={
          ehAdmin
            ? semServicos
              ? 'Cadastre os serviços e os preços particulares para mostrar a economia do plano.'
              : 'Ative um plano para mostrar a economia ao cliente.'
            : 'Peça ao administrador do clube para cadastrar. Enquanto isso, use o Atender normalmente.'
        }
        acao={
          ehAdmin ? (
            <AcaoPrincipal tamanho="lg" href={`/${slug}/admin/${semServicos ? 'servicos' : 'planos'}`}>
              {semServicos ? 'Cadastrar serviços' : 'Ver planos'}
            </AcaoPrincipal>
          ) : undefined
        }
      />
    )
  }

  const conteudo = (
    <Conteudo
      comparacao={dados}
      clube={clube}
      slug={slug}
      beneficios={beneficios}
      planoId={planoId ?? planoInicial(dados.plans)}
      aoMudarPlano={setPlanoId}
      telaCheia={telaCheia}
      aoAlternarTelaCheia={() => setTelaCheia(v => !v)}
    />
  )

  if (telaCheia) {
    return (
      <div role="dialog" aria-modal="true" aria-label="Comparativo em tela cheia" className="fixed inset-0 z-50 overflow-y-auto bg-[#F8F9FB]">
        <div className="mx-auto w-full max-w-4xl px-4 py-8">{conteudo}</div>
      </div>
    )
  }
  return conteudo
}
