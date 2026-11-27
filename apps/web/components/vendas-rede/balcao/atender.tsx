'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'
import type { AtendimentoBalcaoInput, ResultadoBalcao, PublicTenantService, VendasPessoaBalcao, VendasPlanoBalcao } from '@annetec/contracts'
import { balcaoPlanosAction, balcaoRegistrarAtendimentoAction } from '@/lib/actions/vendas-balcao-api'
import { BotaoTexto } from './campo'
import { Concluido, type ConcluidoInfo } from './concluido'
import { formatarCelular } from '../ui/mascaras'
import { useBalcao } from './contexto'
import { PassoDados } from './passo-dados'
import { PassoOferta } from './passo-oferta'
import { PassoPessoa } from './passo-pessoa'
import { PassoResultado, type ExtraRegistro } from './passo-resultado'
import { useComparativo } from './use-comparativo'
import {
  RASCUNHO_INICIAL,
  dataOuUndefined,
  gravarRascunho,
  lerRascunho,
  limparRascunho,
  soDigitos,
  type DadosPessoa,
  type PassoAtendimento,
  type Rascunho,
  type SimulacaoServico,
} from './rascunho'
import { mensagemDoErro } from '@/lib/vendas-rede/erros'

/** O rascunho ainda não reflete o serviço do catálogo (nome ou valor diferentes). */
const servicoDesatualizado = (r: Rascunho, s: PublicTenantService): boolean => r.dados.servico !== s.name || r.valor !== s.privatePrice

const ORDEM: PassoAtendimento[] = ['pessoa', 'dados', 'oferta', 'resultado']
const ANTERIOR: Record<PassoAtendimento, PassoAtendimento | null> = { pessoa: null, dados: 'pessoa', oferta: 'dados', resultado: 'oferta' }
const CAMPOS_DADOS = ['nome', 'telefone', 'documento', 'email', 'dataNascimento'] as const
const CAMPOS_OFERTA = ['servico', 'valorTabela', 'planoId'] as const

const ROTULO_CAMPO: Record<string, string> = {
  nome: 'nome',
  telefone: 'celular',
  documento: 'CPF',
  email: 'e-mail',
  dataNascimento: 'data de nascimento',
  servico: 'serviço',
  valorTabela: 'valor',
  planoId: 'plano',
}

/** "Falta preencher: CPF e e-mail." com os campos que de fato faltam. */
function textoDoQueFalta(chaves: string[]): string {
  const nomes = [...new Set(chaves.map(c => ROTULO_CAMPO[c] ?? c))]
  if (nomes.length === 0) return 'Faltam dados para continuar.'
  const lista = nomes.length === 1 ? nomes[0]! : `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`
  return `Falta preencher: ${lista}.`
}

function montarInput(r: Rascunho, resultado: ResultadoBalcao, catalogo: PublicTenantService[] | undefined, extra?: ExtraRegistro): AtendimentoBalcaoInput {
  const d = r.dados
  const documento = soDigitos(d.documento)
  const telefone = soDigitos(d.telefone)
  // Só vale o serviço do catálogo se o catálogo carregou e ainda contém o serviço (senão vai o que foi digitado).
  const servicoId = r.servicoId && catalogo?.some(c => c.id === r.servicoId) ? r.servicoId : null
  return {
    nome: d.nome.trim(),
    documento: documento || undefined,
    telefone: telefone || undefined,
    email: d.email.trim() || undefined,
    dataNascimento: dataOuUndefined(d.dataNascimento),
    // Com serviço do catálogo, nome e valor saem do catálogo no servidor.
    servicoId: servicoId ?? undefined,
    servico: servicoId ? undefined : d.servico.trim(),
    valorTabela: servicoId ? undefined : r.valor,
    planoId: r.planoId ?? undefined,
    resultado,
    observacoes: extra?.observacoes,
    formaPagamento: resultado === 'assinou' ? (extra?.formaPagamento ?? 'pix') : undefined,
  }
}

/** Confere no aparelho o que a API exigiria, para apontar o campo antes de enviar. */
function conferir(r: Rascunho, resultado: ResultadoBalcao): { erros: Record<string, string>; passo: PassoAtendimento } | null {
  const d = r.dados
  const erros: Record<string, string> = {}
  let passo: PassoAtendimento = 'dados'
  if (d.nome.trim().length < 2) erros.nome = 'Informe o nome.'
  if (d.servico.trim().length < 2) {
    erros.servico = 'Informe o serviço.'
    if (!Object.keys(erros).some(k => k !== 'servico')) passo = 'oferta'
  }
  if (resultado === 'vai_pensar' || resultado === 'assinou') {
    const tel = soDigitos(d.telefone).length
    if (tel < 10 || tel > 11) erros.telefone = 'Informe o celular com DDD.'
  }
  if (resultado === 'assinou') {
    if (soDigitos(d.documento).length !== 11) erros.documento = 'Informe o CPF para assinar.'
    if (!/^\S+@\S+\.\S+$/.test(d.email.trim())) erros.email = 'Informe um e-mail válido para assinar.'
    if (!dataOuUndefined(d.dataNascimento)) erros.dataNascimento = 'Informe a data de nascimento.'
    if (!r.planoId) {
      erros.planoId = 'Escolha um plano para assinar.'
      if (!CAMPOS_DADOS.some(c => erros[c])) passo = 'oferta'
    }
  }
  if (Object.keys(erros).length === 0) return null
  if (CAMPOS_DADOS.some(c => erros[c])) passo = 'dados'
  return { erros, passo }
}

export function AtenderPagina() {
  const { slug, unidade } = useBalcao()
  const [r, setR] = useState<Rascunho>(RASCUNHO_INICIAL)
  const [pronto, setPronto] = useState(false)
  const [erros, setErros] = useState<Record<string, string>>({})
  const [erroGeral, setErroGeral] = useState<string | null>(null)
  const [enviando, setEnviando] = useState<ResultadoBalcao | null>(null)
  const [registrandoAssoc, setRegistrandoAssoc] = useState(false)
  const [concluido, setConcluido] = useState<ConcluidoInfo | null>(null)
  const [planos, setPlanos] = useState<VendasPlanoBalcao[] | null>(null)
  const [erroPlanos, setErroPlanos] = useState<string | null>(null)
  const topo = useRef<HTMLDivElement>(null)
  const comparativo = useComparativo(slug)

  useEffect(() => {
    const salvo = lerRascunho(slug)
    // Links do comparativo (`/balcao?planoId=&servicoId=`) pré-selecionam plano e serviço.
    const query = new URLSearchParams(window.location.search)
    const planoQuery = query.get('planoId')
    const servicoQuery = query.get('servicoId')
    const base = salvo ?? RASCUNHO_INICIAL
    setR(planoQuery || servicoQuery ? { ...base, planoId: planoQuery ?? base.planoId, servicoId: servicoQuery ?? base.servicoId } : base)
    setPronto(true)
  }, [slug])

  // Preenche nome e valor do serviço vindo do rascunho ou da URL; se ele saiu do catálogo, volta ao modo digitado.
  useEffect(() => {
    const catalogo = comparativo.dados?.services
    if (!pronto || !catalogo || !r.servicoId) return
    const s = catalogo.find(c => c.id === r.servicoId)
    if (!s) setR(a => ({ ...a, servicoId: null }))
    else if (servicoDesatualizado(r, s)) setR(a => ({ ...a, valor: s.privatePrice, dados: { ...a.dados, servico: s.name } }))
  }, [pronto, comparativo.dados, r])

  useEffect(() => {
    if (pronto && !concluido) gravarRascunho(slug, r)
  }, [pronto, concluido, slug, r])

  const carregarPlanos = useCallback(async () => {
    setErroPlanos(null)
    const res = await balcaoPlanosAction(slug)
    if (res.success) setPlanos(res.data)
    else setErroPlanos(res.error)
  }, [slug])

  useEffect(() => {
    void carregarPlanos()
  }, [carregarPlanos])

  useEffect(() => {
    topo.current?.scrollIntoView({ block: 'start' })
    window.scrollTo({ top: 0 })
  }, [r.passo, concluido])

  const ir = (passo: PassoAtendimento, retorno: PassoAtendimento | null = null) => setR(a => ({ ...a, passo, retorno }))

  const mudarDados = (patch: Partial<DadosPessoa>) => {
    setR(a => ({ ...a, dados: { ...a.dados, ...patch } }))
    setErros(e => {
      const resto = { ...e }
      for (const k of Object.keys(patch)) delete resto[k]
      return resto
    })
  }

  const novo = () => {
    limparRascunho(slug)
    setR(RASCUNHO_INICIAL)
    setErros({})
    setErroGeral(null)
    setConcluido(null)
    setEnviando(null)
  }

  const plano = planos?.find(p => p.id === r.planoId)

  /** Digitar serviço ou valor à mão larga o serviço do catálogo: o que vale é o digitado. */
  const digitarServico = (servico: string) => {
    mudarDados({ servico })
    setR(a => (a.servicoId ? { ...a, servicoId: null } : a))
  }
  const digitarValor = (valor: number) => setR(a => ({ ...a, valor, servicoId: null }))
  const guardarSimulacao = useCallback((simulacao: SimulacaoServico) => setR(a => (a.servicoId === simulacao.servicoId ? { ...a, simulacao } : a)), [])

  /** `null` = "Outro serviço (digitar)": larga o serviço do catálogo e o valor dele. */
  const escolherServico = (s: PublicTenantService | null) => {
    setErros(e => {
      const { servico: _s, valorTabela: _v, ...resto } = e
      return resto
    })
    setR(a =>
      s
        ? { ...a, servicoId: s.id, valor: s.privatePrice, dados: { ...a.dados, servico: s.name } }
        : a.servicoId
          ? { ...a, servicoId: null, valor: 0, dados: { ...a.dados, servico: '' } }
          : a,
    )
  }

  function aposFalha(res: { error: string; code?: string; fieldErrors?: Record<string, string> }) {
    const campos = res.fieldErrors ?? {}
    if (Object.keys(campos).length > 0) {
      setErros(campos)
      const passo: PassoAtendimento = CAMPOS_DADOS.some(c => campos[c]) ? 'dados' : CAMPOS_OFERTA.some(c => campos[c]) ? 'oferta' : 'resultado'
      setErroGeral(res.error)
      toast.error(textoDoQueFalta(Object.keys(campos)), { description: 'Confira os campos marcados.' })
      ir(passo, passo === 'resultado' ? null : 'resultado')
    } else {
      setErroGeral(res.error)
      toast.error(mensagemDoErro(res.code, res.error))
    }
  }

  async function registrar(resultado: ResultadoBalcao, extra?: ExtraRegistro) {
    setErroGeral(null)
    const falta = conferir(r, resultado)
    if (falta) {
      setErros(falta.erros)
      toast.error(textoDoQueFalta(Object.keys(falta.erros)), { description: 'Confira os campos marcados.' })
      ir(falta.passo, 'resultado')
      return
    }
    setEnviando(resultado)
    const res = await balcaoRegistrarAtendimentoAction(slug, montarInput(r, resultado, comparativo.dados?.services, extra))
    setEnviando(null)
    if (!res.success) {
      aposFalha(res)
      return
    }
    limparRascunho(slug)
    setErros({})
    toast.success(resultado === 'assinou' ? 'Adesão registrada' : 'Atendimento registrado')
    setConcluido({
      resultado,
      nome: r.dados.nome.trim(),
      telefone: r.dados.telefone,
      servico: r.dados.servico.trim(),
      valorTabela: r.valor,
      plano,
      simulacao: plano && r.simulacao && r.simulacao.servicoId === r.servicoId ? r.simulacao.porPlano[plano.id] : undefined,
      comCatalogo: Boolean(r.servicoId),
      documento: r.dados.documento,
      email: r.dados.email.trim(),
      checkout: res.data.checkout,
      forma: extra?.formaPagamento,
      unidade,
    })
  }

  async function registrarAssociado(pessoa: VendasPessoaBalcao, doc: { documento?: string; telefone?: string }) {
    setRegistrandoAssoc(true)
    const res = await balcaoRegistrarAtendimentoAction(slug, {
      nome: pessoa.nome?.trim() || 'Associado',
      documento: doc.documento,
      telefone: doc.telefone,
      servico: 'Atendimento de associado',
      valorTabela: 0,
      resultado: 'ja_associado',
    })
    setRegistrandoAssoc(false)
    if (!res.success) {
      toast.error(mensagemDoErro(res.code, res.error))
      return
    }
    limparRascunho(slug)
    toast.success('Atendimento registrado')
    setConcluido({
      resultado: 'ja_associado',
      nome: pessoa.nome ?? 'Associado',
      telefone: doc.telefone ? formatarCelular(doc.telefone) : '',
      servico: 'Atendimento de associado',
      valorTabela: 0,
      checkout: null,
      unidade,
    })
  }

  if (!pronto) return null

  if (concluido) {
    return (
      <div ref={topo} className="scroll-mt-24">
        <Concluido info={concluido} aoNovo={novo} />
      </div>
    )
  }

  const idx = ORDEM.indexOf(r.passo)
  const anterior = ANTERIOR[r.passo]

  return (
    <div ref={topo} className="flex scroll-mt-24 flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <p className="m-0 text-sm font-semibold text-muted-foreground" aria-live="polite">
          Passo {idx + 1} de {ORDEM.length}
        </p>
        {r.passo !== 'pessoa' ? (
          <BotaoTexto onClick={() => (r.retorno ? ir(r.retorno) : anterior && ir(anterior))} className="-mr-3">
            <ArrowLeft className="size-4" aria-hidden="true" /> {r.retorno ? 'Voltar ao atendimento' : 'Voltar'}
          </BotaoTexto>
        ) : (
          (r.dados.nome || r.dados.servico || r.busca.texto) && (
            <BotaoTexto onClick={novo} className="-mr-3">Recomeçar</BotaoTexto>
          )
        )}
      </div>
      <div aria-hidden="true" className="flex gap-1.5">
        {ORDEM.map((p, i) => (
          <span key={p} className={`h-1.5 flex-1 rounded-full ${i <= idx ? 'bg-[var(--vr-accent,#1E2A4A)]' : 'bg-[#EAECF0]'}`} />
        ))}
      </div>

      {erroGeral && r.passo !== 'resultado' ? (
        <p role="alert" className="m-0 rounded-xl bg-[#FEF3F2] px-4 py-3 text-sm font-medium text-[#B42318]">
          {erroGeral}
        </p>
      ) : null}

      {r.passo === 'pessoa' ? (
        <PassoPessoa
          busca={r.busca}
          aoMudarBusca={busca => setR(a => ({ ...a, busca }))}
          registrando={registrandoAssoc}
          aoRegistrarAssociado={registrarAssociado}
          aoContinuar={(patch, leadEncontrado) => {
            setR(a => ({ ...a, dados: { ...a.dados, ...patch }, leadEncontrado, passo: 'dados', retorno: null }))
          }}
        />
      ) : null}

      {r.passo === 'dados' ? (
        <PassoDados
          dados={r.dados}
          aoMudar={mudarDados}
          erros={erros}
          leadEncontrado={r.leadEncontrado}
          rotuloContinuar={r.retorno ? 'Salvar e voltar' : 'Continuar'}
          aoContinuar={() => {
            if (r.dados.nome.trim().length < 2) {
              setErros(e => ({ ...e, nome: 'Informe o nome.' }))
              return
            }
            setErroGeral(null)
            ir(r.retorno ?? 'oferta')
          }}
        />
      ) : null}

      {r.passo === 'oferta' ? (
        <PassoOferta
          planos={planos}
          erroPlanos={erroPlanos}
          recarregarPlanos={() => void carregarPlanos()}
          servico={r.dados.servico}
          aoMudarServico={digitarServico}
          valor={r.valor}
          aoMudarValor={digitarValor}
          simulacao={r.simulacao}
          aoSimular={guardarSimulacao}
          planoId={r.planoId}
          servicoId={r.servicoId}
          aoEscolherServico={escolherServico}
          comparativo={comparativo}
          erros={erros}
          aoEscolher={(p, valor) => {
            setErros({})
            setErroGeral(null)
            setR(a => ({ ...a, planoId: p.id, valor, passo: 'resultado', retorno: null }))
          }}
          aoSeguirSemPlano={() => {
            if (r.dados.servico.trim().length < 2) {
              setErros(e => ({ ...e, servico: 'Informe o serviço.' }))
              return
            }
            setR(a => ({ ...a, planoId: null, passo: 'resultado', retorno: null }))
          }}
        />
      ) : null}

      {r.passo === 'resultado' ? (
        <PassoResultado
          dados={r.dados}
          valor={r.valor}
          plano={plano}
          servicoId={r.servicoId}
          simulacao={r.simulacao}
          aoSimular={guardarSimulacao}
          enviando={enviando}
          erroGeral={erroGeral}
          aoRegistrar={(res, extra) => void registrar(res, extra)}
          aoEditar={p => ir(p, 'resultado')}
        />
      ) : null}
    </div>
  )
}
