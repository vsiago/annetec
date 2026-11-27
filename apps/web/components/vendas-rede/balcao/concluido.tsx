'use client'

import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Clock3, ExternalLink, MessageCircle, Smartphone } from 'lucide-react'
import { formatBoletoLine, type CheckoutResult, type ResultadoBalcao, type SimulacaoBalcao, type VendasPlanoBalcao } from '@annetec/contracts'
import { AcaoPrincipal } from '../ui/acao-principal'
import { CopiarBotao } from '../ui/copiar-botao'
import { formatarCpf, formatarMoeda, primeiroNome } from '../ui/mascaras'
import { QrCode } from '../ui/qr-code'
import { simularEconomia } from '../ui/simulador-economia'
import { montarWaLink } from '../ui/wa-link'
import { useBalcao } from './contexto'

export type ConcluidoInfo = {
  resultado: ResultadoBalcao
  nome: string
  telefone: string
  servico: string
  valorTabela: number
  plano?: VendasPlanoBalcao
  /** Cálculo do servidor para o plano (serviço do catálogo). Sem ele e com `comCatalogo`, a mensagem não cita preço com plano. */
  simulacao?: SimulacaoBalcao
  comCatalogo?: boolean
  /** CPF e e-mail do cliente (o login do portal do associado usa os dois). */
  documento?: string
  email?: string
  checkout: CheckoutResult | null
  forma?: 'pix' | 'boleto'
  unidade: string
}

function linkWa(telefone: string, texto: string): string {
  return montarWaLink(telefone, texto) ?? `https://wa.me/?text=${encodeURIComponent(texto)}`
}

function textoPagamento(info: ConcluidoInfo): string {
  const abertura = `Olá, ${primeiroNome(info.nome)}! Aqui é da ${info.unidade}.`
  const plano = info.plano ? ` Plano ${info.plano.nome}: ${formatarMoeda(info.plano.precoMensal)}/mês.` : ''
  const c = info.checkout?.charge
  if (c?.pix?.payload) return `${abertura}${plano} Para ativar, pague o Pix copia e cola:\n\n${c.pix.payload}`
  if (c?.boleto) {
    const linha = formatBoletoLine(c.boleto.identificationField)
    return `${abertura}${plano} Para ativar, pague o boleto.\nLinha digitável: ${linha}${c.boleto.url ? `\nBoleto: ${c.boleto.url}` : ''}`
  }
  return `${abertura}${plano} Sua adesão foi registrada.`
}

function textoOferta(info: ConcluidoInfo): string {
  const abertura = `Olá, ${primeiroNome(info.nome)}! Obrigado pela visita à ${info.unidade}.`
  if (!info.plano) {
    return `${abertura} Quando quiser conhecer nossos planos, é só responder esta mensagem.`
  }
  const servico = info.servico ? info.servico.toLowerCase() : 'o atendimento'
  const adesao = info.plano.adesao ? ` + adesão de ${formatarMoeda(info.plano.adesao)}` : ''
  const mensalidade = `Mensalidade de ${formatarMoeda(info.plano.precoMensal)}${adesao}. Quando decidir, é só responder esta mensagem.`
  // Com serviço do catálogo vale o cálculo do servidor (preço fixo, desconto do serviço ou do plano); sem ele, a conta local.
  const r = info.simulacao ?? (info.comCatalogo ? null : simularEconomia(info.valorTabela, info.plano))
  if (!r) return `${abertura} O valor de hoje para ${servico} é ${formatarMoeda(info.valorTabela)}. Com o plano ${info.plano.nome} você tem condições especiais. ${mensalidade}`
  const percentual = info.simulacao
    ? info.valorTabela > 0
      ? Math.round((info.simulacao.economiaNaConsulta / info.valorTabela) * 1000) / 10
      : 0
    : info.plano.descontoPercentual
  return (
    `${abertura} O valor de hoje para ${servico} é ${formatarMoeda(info.valorTabela)}. ` +
    `Com o plano ${info.plano.nome} ficaria ${formatarMoeda(r.valorComPlano)} (−${percentual.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} %), ` +
    `uma economia de ${formatarMoeda(r.economiaNaConsulta)} já na primeira consulta. ${mensalidade}`
  )
}

function validade(expiresAt: string | null | undefined): string | null {
  if (!expiresAt) return null
  const d = new Date(expiresAt)
  if (Number.isNaN(d.getTime())) return null
  return `Válido até ${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
}

/** "•••.456.789-••": o suficiente para a pessoa se reconhecer sem expor o CPF inteiro na tela. */
function cpfMascarado(documento: string | undefined): string {
  const f = formatarCpf(documento)
  return f.length === 14 ? `•••.${f.slice(4, 11)}-••` : f
}

/** Acesso ao portal do associado: link de login com CPF e e-mail, botão copiar e QR do link. */
function AcessoCliente({ info }: { info: ConcluidoInfo }) {
  const { slug } = useBalcao()
  const [origem, setOrigem] = useState('')
  useEffect(() => setOrigem(window.location.origin), [])
  const link = `${origem}/${slug}/login`
  return (
    <section aria-labelledby="acesso-cliente" className="flex flex-col gap-3 rounded-3xl border border-border bg-white p-5">
      <h2 id="acesso-cliente" className="m-0 flex items-center gap-2 text-xl font-bold text-foreground">
        <Smartphone className="size-6" aria-hidden="true" /> Acesso do cliente
      </h2>
      <p className="m-0 text-base text-foreground">
        O portal do associado já está liberado. Entre em <span className="break-all font-semibold">{link}</span> com o CPF{' '}
        <span className="font-semibold tabular-nums">{cpfMascarado(info.documento)}</span>
        {info.email ? (
          <>
            {' '}e o e-mail <span className="break-all font-semibold">{info.email}</span>
          </>
        ) : null}
        .
      </p>
      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center">
        {origem ? <QrCode valor={link} tamanho={128} titulo="QR code do link de acesso ao portal do associado" /> : null}
        <CopiarBotao texto={link} rotulo="Copiar link de acesso" mensagem="Link copiado" className="min-h-14 w-full text-base sm:w-auto" />
      </div>
    </section>
  )
}

/** Tela final: confirmação (aria-live), pagamento da assinatura ou resumo do "vai pensar" e "Novo atendimento". */
export function Concluido({ info, aoNovo }: { info: ConcluidoInfo; aoNovo: () => void }) {
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    titulo.current?.focus()
  }, [])

  const charge = info.checkout?.charge ?? null
  const pix = charge?.pix ?? null
  const boleto = charge?.boleto ?? null
  const ehAssinatura = info.resultado === 'assinou'

  const cabecalho: Record<ResultadoBalcao, { titulo: string; texto: string }> = {
    assinou: {
      titulo: 'Adesão registrada',
      texto: charge
        ? 'Falta só o pagamento. Mostre o código ou envie pelo WhatsApp.'
        : 'A adesão foi registrada, mas o código de pagamento ainda não apareceu. Confira o atendimento no Histórico em instantes.',
    },
    vai_pensar: { titulo: 'Atendimento registrado', texto: 'Anotamos um retorno para daqui a 2 dias. Envie o resumo para a pessoa não esquecer.' },
    recusou: { titulo: 'Atendimento registrado', texto: 'Anotamos que a pessoa não quis o plano.' },
    ja_associado: { titulo: 'Atendimento registrado', texto: 'Atendimento de associado salvo.' },
    so_informacao: { titulo: 'Atendimento registrado', texto: 'Salvo como só informação.' },
  }
  const c = cabecalho[info.resultado]
  const Icone = info.resultado === 'vai_pensar' ? Clock3 : CheckCircle2

  return (
    <div className="flex flex-col gap-5">
      <div role="status" aria-live="polite" className="flex items-start gap-3 rounded-3xl border border-[#ABEFC6] bg-[#ECFDF3] p-5">
        <Icone className="mt-0.5 size-8 shrink-0 text-[#067647]" aria-hidden="true" />
        <div className="min-w-0">
          <h1 ref={titulo} tabIndex={-1} className="m-0 text-2xl font-bold text-[#054F31] outline-none">
            {c.titulo}
          </h1>
          <p className="m-0 mt-1 text-base text-[#054F31]">{c.texto}</p>
        </div>
      </div>

      {ehAssinatura && pix ? (
        <section aria-label="Pagamento por Pix" className="flex flex-col items-center gap-4 rounded-3xl border border-border bg-white p-5">
          <p className="m-0 text-lg font-semibold text-foreground">
            Pix de <span className="tabular-nums">{formatarMoeda(charge?.amount)}</span>
          </p>
          {pix.qrCodeBase64 ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`data:image/png;base64,${pix.qrCodeBase64}`}
              alt="QR Code do Pix"
              className="size-60 rounded-xl border border-border bg-white p-2 [image-rendering:pixelated]"
            />
          ) : (
            <QrCode valor={pix.payload} tamanho={240} titulo="QR Code do Pix" />
          )}
          {validade(pix.expiresAt) ? <p className="m-0 text-sm text-muted-foreground">{validade(pix.expiresAt)}</p> : null}
          <div className="flex w-full flex-col gap-2">
            <label htmlFor="pix-copia" className="text-sm font-semibold text-foreground">Pix copia e cola</label>
            <textarea
              id="pix-copia"
              readOnly
              rows={3}
              value={pix.payload}
              onFocus={e => e.currentTarget.select()}
              className="w-full resize-none rounded-xl border border-border bg-[#F8F9FB] p-3 font-mono text-xs text-foreground"
            />
            <CopiarBotao texto={pix.payload} rotulo="Copiar código Pix" mensagem="Código Pix copiado" className="min-h-14 w-full text-base" />
          </div>
        </section>
      ) : null}

      {ehAssinatura && !pix && boleto ? (
        <section aria-label="Pagamento por boleto" className="flex flex-col gap-4 rounded-3xl border border-border bg-white p-5">
          <p className="m-0 text-lg font-semibold text-foreground">
            Boleto de <span className="tabular-nums">{formatarMoeda(charge?.amount)}</span>
            {charge?.dueDate ? ` · vence em ${new Date(`${charge.dueDate}T12:00:00`).toLocaleDateString('pt-BR')}` : ''}
          </p>
          <div className="flex flex-col gap-2">
            <p className="m-0 text-sm font-semibold text-foreground">Linha digitável</p>
            <p className="m-0 break-all rounded-xl bg-[#F8F9FB] p-3 font-mono text-base text-foreground">
              {formatBoletoLine(boleto.identificationField)}
            </p>
            <CopiarBotao texto={boleto.identificationField} rotulo="Copiar linha digitável" mensagem="Linha digitável copiada" className="min-h-14 w-full text-base" />
          </div>
          {boleto.url ? (
            <AcaoPrincipal href={boleto.url} target="_blank" rel="noopener noreferrer" tamanho="xl" bloco variante="secundaria" icone={<ExternalLink />}>
              Abrir o boleto
            </AcaoPrincipal>
          ) : null}
        </section>
      ) : null}

      {ehAssinatura && charge ? (
        <AcaoPrincipal
          href={linkWa(info.telefone, textoPagamento(info))}
          target="_blank"
          rel="noopener noreferrer"
          tamanho="xl"
          bloco
          icone={<MessageCircle />}
        >
          Enviar pelo WhatsApp
        </AcaoPrincipal>
      ) : null}

      {ehAssinatura ? <AcessoCliente info={info} /> : null}

      {info.resultado === 'vai_pensar' ? (
        <section aria-label="Resumo para enviar" className="flex flex-col gap-3 rounded-3xl border border-border bg-white p-5">
          <p className="m-0 whitespace-pre-line rounded-xl bg-[#F8F9FB] p-3 text-sm leading-relaxed text-foreground">{textoOferta(info)}</p>
          <AcaoPrincipal
            href={linkWa(info.telefone, textoOferta(info))}
            target="_blank"
            rel="noopener noreferrer"
            tamanho="xl"
            bloco
            icone={<MessageCircle />}
          >
            Enviar resumo pelo WhatsApp
          </AcaoPrincipal>
        </section>
      ) : null}

      <AcaoPrincipal tamanho="xl" bloco variante={ehAssinatura && charge ? 'secundaria' : info.resultado === 'vai_pensar' ? 'secundaria' : 'principal'} onClick={aoNovo}>
        Novo atendimento
      </AcaoPrincipal>
    </div>
  )
}
