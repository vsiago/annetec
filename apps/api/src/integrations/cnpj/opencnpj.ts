import { onlyDigits, type CnpjLookupPartner, type CnpjLookupResult } from '@annetec/contracts'

/**
 * Consulta de CNPJ na OpenCNPJ (`api.opencnpj.org/:cnpj`, dados abertos da
 * Receita, sem chave). Provedor de FALLBACK da BrasilAPI. O mapeador é puro e
 * devolve o mesmo tipo de `mapBrasilApiCnpj`.
 */

export const OPENCNPJ_URL = 'https://api.opencnpj.org'

export interface OpenCnpjBody {
  cnpj?: string | number | null
  razao_social?: string | null
  nome_fantasia?: string | null
  situacao_cadastral?: string | null
  data_situacao_cadastral?: string | null
  data_inicio_atividade?: string | null
  cnae_principal?: string | number | null
  cnaes?: { codigo?: string | number | null; descricao?: string | null; is_principal?: boolean | null }[] | null
  codigo_natureza_juridica?: string | number | null
  natureza_juridica?: string | null
  tipo_logradouro?: string | null
  logradouro?: string | null
  numero?: string | number | null
  complemento?: string | null
  bairro?: string | null
  cep?: string | number | null
  uf?: string | null
  municipio?: string | null
  email?: string | null
  telefones?: { ddd?: string | null; numero?: string | null; is_fax?: boolean | null }[] | null
  capital_social?: string | number | null
  porte_empresa?: string | null
  opcao_mei?: string | boolean | null
  motivo_situacao_cadastral?: { codigo?: string | null; descricao?: string | null } | null
  QSA?:
    | {
        nome_socio?: string | null
        cnpj_cpf_socio?: string | null
        qualificacao_socio?: string | null
        data_entrada_sociedade?: string | null
      }[]
    | null
}

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const trimmed = String(value).trim()
  return trimmed === '' ? null : trimmed
}

function isoDate(value: unknown): string | null {
  const raw = text(value)
  if (!raw) return null
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw)
  return match ? match[1]! : null
}

function cnaeCode(value: unknown): string | null {
  const digits = onlyDigits(text(value))
  if (!digits || Number(digits) === 0) return null
  return digits.padStart(7, '0').slice(0, 7)
}

/** "120000000000,00" (vírgula decimal) ou número → number. */
function money(value: unknown): number | null {
  const raw = text(value)
  if (raw === null) return null
  const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw
  const n = Number(normalized)
  return Number.isFinite(n) ? n : null
}

/** Corpo da OpenCNPJ → `CnpjLookupResult` (sem `cached`/`fetchedAt`). */
export function mapOpenCnpj(body: OpenCnpjBody, fallbackCnpj: string): Omit<CnpjLookupResult, 'cached' | 'fetchedAt'> {
  const cnaes = body.cnaes ?? []
  const mainCode = cnaeCode(body.cnae_principal)
  const mainEntry = cnaes.find(c => c?.is_principal) ?? cnaes.find(c => cnaeCode(c?.codigo) === mainCode)
  const natureDigits = onlyDigits(text(body.codigo_natureza_juridica))
  const street = [text(body.tipo_logradouro), text(body.logradouro)].filter(Boolean).join(' ')
  const cep = onlyDigits(text(body.cep))
  const reason = text(body.motivo_situacao_cadastral?.descricao)
  const phoneEntry = (body.telefones ?? []).find(t => !t?.is_fax && onlyDigits(`${t?.ddd ?? ''}${t?.numero ?? ''}`))
  const mei = text(body.opcao_mei)?.toUpperCase()

  const partners: CnpjLookupPartner[] = (body.QSA ?? [])
    .filter(p => text(p?.nome_socio))
    .map(p => ({
      name: text(p.nome_socio)!,
      document: text(p.cnpj_cpf_socio),
      qualification: text(p.qualificacao_socio),
      entryDate: isoDate(p.data_entrada_sociedade),
    }))

  return {
    cnpj: onlyDigits(text(body.cnpj)) || fallbackCnpj,
    legalName: text(body.razao_social) ?? '',
    tradeName: text(body.nome_fantasia),
    legalNatureCode: natureDigits ? natureDigits.padStart(4, '0').slice(0, 4) : null,
    legalNatureName: text(body.natureza_juridica),
    mei: mei === 'S' || mei === 'TRUE' ? true : mei === 'N' || mei === 'FALSE' ? false : null,
    registrationStatus: (text(body.situacao_cadastral) ?? 'DESCONHECIDA').toUpperCase(),
    registrationStatusDate: isoDate(body.data_situacao_cadastral),
    registrationStatusReason: reason && reason.toUpperCase() !== 'SEM MOTIVO' ? reason : null,
    openingDate: isoDate(body.data_inicio_atividade),
    size: text(body.porte_empresa)?.toUpperCase() ?? null,
    shareCapital: money(body.capital_social),
    mainCnae: mainCode ? { code: mainCode, description: text(mainEntry?.descricao) ?? '' } : null,
    secondaryCnaes: cnaes
      .filter(c => !c?.is_principal && cnaeCode(c?.codigo) !== mainCode)
      .map(c => ({ code: cnaeCode(c?.codigo), description: text(c?.descricao) ?? '' }))
      .filter((item): item is { code: string; description: string } => item.code !== null),
    address: {
      cep: cep.length === 8 ? cep : cep ? cep.padStart(8, '0') : null,
      street: street || null,
      number: text(body.numero),
      complement: text(body.complemento),
      neighborhood: text(body.bairro),
      city: text(body.municipio),
      state: text(body.uf)?.toUpperCase() ?? null,
    },
    email: text(body.email)?.toLowerCase() ?? null,
    phone: phoneEntry ? onlyDigits(`${phoneEntry.ddd ?? ''}${phoneEntry.numero ?? ''}`) || null : null,
    partners,
    provider: 'opencnpj',
  }
}

export type OpenCnpjOutcome =
  | { kind: 'found'; body: OpenCnpjBody }
  | { kind: 'not_found' }
  | { kind: 'unavailable'; reason: string }

/** GET na OpenCNPJ com timeout. Nunca lança. */
export async function fetchOpenCnpj(cnpj: string, timeoutMs: number): Promise<OpenCnpjOutcome> {
  try {
    const response = await fetch(`${OPENCNPJ_URL}/${cnpj}`, {
      headers: { accept: 'application/json', 'user-agent': 'ANNETEC-Contratacao/1.0' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (response.status === 404 || response.status === 400) return { kind: 'not_found' }
    if (!response.ok) return { kind: 'unavailable', reason: `HTTP ${response.status}` }
    const body = (await response.json()) as OpenCnpjBody
    if (!body || typeof body !== 'object' || !text(body.razao_social)) {
      return { kind: 'unavailable', reason: 'Resposta sem razão social' }
    }
    return { kind: 'found', body }
  } catch (error) {
    const reason = error instanceof Error ? (error.name === 'TimeoutError' ? 'Tempo esgotado' : error.message) : 'Erro'
    return { kind: 'unavailable', reason }
  }
}
