import { pgEnum } from 'drizzle-orm/pg-core'

/**
 * Enums do Postgres derivados de `@annetec/contracts/annetec/enums`. Mantidos
 * aqui em literais explícitos porque o drizzle-kit precisa dos valores em
 * tempo de compilação para gerar a migração.
 *
 * Papel de plataforma e papel de inquilino NÃO são enums do Postgres aqui:
 * são o campo `role` (texto livre) de `user`/`member`, tabelas do Better Auth
 * (auth.ts) — colunas dele, formato dele.
 */
export const tenantStatusEnum = pgEnum('tenant_status', ['trial', 'active', 'suspended', 'cancelled'])

/** `operator` = inquilino/administradora; `platform` = a própria Annetec operando. */
export const tenantKindEnum = pgEnum('tenant_kind', ['operator', 'platform'])

/** Segmento do inquilino: `organizacao` (clube clássico, padrão) ou `clinica` (catálogo de serviços). */
export const tenantSegmentEnum = pgEnum('tenant_segment', ['organizacao', 'clinica'])

export const contractStatusEnum = pgEnum('contract_status', [
  'pendente',
  'produzido',
  'ativo',
  'suspenso',
  'cancelado',
  'desconhecido',
])

export const beneficiaryKindEnum = pgEnum('beneficiary_kind', ['titular', 'dependente', 'agregado'])

export const leadStatusEnum = pgEnum('lead_status', [
  'new',
  'contacted',
  'qualified',
  'proposal',
  'negotiation',
  'closed',
  'lost',
])

export const interactionTypeEnum = pgEnum('interaction_type', [
  'call',
  'email',
  'meeting',
  'note',
  'whatsapp',
])

export const saleStatusEnum = pgEnum('sale_status', ['pending', 'confirmed', 'cancelled'])

export const partnerCategoryEnum = pgEnum('partner_category', [
  'health',
  'dental',
  'pharmacy',
  'wellness',
  'food',
  'education',
  'other',
])

export const benefitCategoryEnum = pgEnum('benefit_category', [
  'health',
  'dental',
  'pharmacy',
  'funeral',
  'discount',
])

/**
 * Andamento do atendimento. Os seis estados são os da mesa de atendimento que
 * a tela do inquilino reproduz, não um resumo dela: distinguir "aguardando
 * usuário" de "aguardando terceiro" é o que permite cobrar o prazo da pessoa
 * certa, e separar "resolvido" de "encerrado" é o que diferencia um chamado
 * que teve solução de um que só foi fechado.
 *
 * `concluido` é o nome legado de `resolvido`, mantido porque remover valor de
 * enum no Postgres exige recriar o tipo. Não usar em gravação nova.
 */
export const appointmentStatusEnum = pgEnum('appointment_status', [
  'aguardando',
  'em_atendimento',
  'aguardando_usuario',
  'aguardando_terceiro',
  'resolvido',
  'encerrado',
  'concluido',
])

/** Por onde o associado procurou o clube. */
export const appointmentChannelEnum = pgEnum('appointment_channel', [
  'telefone',
  'whatsapp',
  'email',
  'app',
  'presencial',
])

export const appointmentPriorityEnum = pgEnum('appointment_priority', ['alta', 'normal', 'baixa'])

/**
 * Sentido da mensagem na thread: `entrada` é o que veio do associado,
 * `saida` o que a equipe respondeu e `nota` o registro interno que o
 * associado nunca vê.
 */
export const appointmentMessageKindEnum = pgEnum('appointment_message_kind', [
  'entrada',
  'saida',
  'nota',
])

export const activeStatusEnum = pgEnum('active_status', ['active', 'inactive'])
