'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { BadgeCheck, ChevronRight, Landmark, Package, UserCog, Wallet } from 'lucide-react'
import { TENANT_SEGMENT_LABELS, type TenantSegment } from '@annetec/contracts'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { updateTenantSegmentAction } from '@/lib/actions/tenant-branding-api'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BrandIdentityCard } from '@/components/admin/brand-identity-card'
import { PageHeader } from '@/components/dashboard/page-header'
import { useTenant } from '@/contexts/tenant-context'

/**
 * Configurações do clube. Mostra só o que existe de verdade: os dados
 * cadastrais e a identidade visual vindos do cadastro do inquilino, e atalhos
 * para os módulos onde cada ajuste é feito e gravado (régua de cobrança,
 * recebimento das mensalidades, usuários, planos, assinatura da plataforma).
 *
 * A versão anterior era uma maquete — integrações, 2FA, backups e termos com
 * status inventados e botões "Salvar" que não gravavam nada.
 */
const SETTINGS_SHORTCUTS = [
  {
    segment: 'faturamento?tab=automacao',
    label: 'Cobrança automática',
    hint: 'Formas de pagamento, régua de lembretes, multa, juros e suspensão.',
    icon: Wallet,
  },
  {
    segment: 'faturamento?tab=recebimento',
    label: 'Recebimento (Asaas)',
    hint: 'A conta Asaas do clube, onde caem as mensalidades. Sem ela, a adesão fica bloqueada.',
    icon: Landmark,
  },
  {
    segment: 'usuarios',
    label: 'Usuários e permissões',
    hint: 'Quem acessa o painel, o portal do vendedor e o do associado.',
    icon: UserCog,
  },
  {
    segment: 'planos',
    label: 'Produtos e planos',
    hint: 'Planos vendidos pelo clube, preços e regras de dependentes.',
    icon: Package,
  },
  {
    segment: 'assinatura',
    label: 'Assinatura da plataforma',
    hint: 'Seu plano ANNETEC, faturas e forma de pagamento.',
    icon: BadgeCheck,
  },
]

export default function AdminConfiguracoesPage() {
  const { tenant } = useTenant()
  if (!tenant) return null

  const base = `/${tenant.slug}/admin`
  const address = tenant.address
  const addressText = address?.street
    ? `${address.street}, ${address.number}${address.complement ? ` - ${address.complement}` : ''} - ${
        address.neighborhood
      }\n${address.city} - ${address.state}, ${address.cep}`
    : '—'

  return (
    <div className="space-y-5">
      <PageHeader title="Configurações" description="Dados do clube, identidade visual e onde ajustar cada parte da operação." />

      <div className="grid gap-5">
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Dados do clube</CardTitle>
            <p className="text-xs text-muted-foreground">
              Cadastro usado na plataforma, nas cobranças e nas comunicações. Para alterar, fale com o suporte
              ANNETEC.
            </p>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome fantasia" value={tenant.name || '—'} />
            <Field label="Razão social" value={tenant.legalName || '—'} />
            <Field label="CNPJ" value={tenant.document || '—'} />
            <Field label="Endereço do portal" value={`/${tenant.slug}`} />
            <Field label="E-mail principal" value={tenant.email || '—'} />
            <Field label="Telefone" value={tenant.phone || '—'} />
            <SegmentField slug={tenant.slug} current={tenant.segment ?? 'organizacao'} />
            <div className="sm:col-span-2">
              <Field label="Endereço" value={addressText} />
            </div>
          </CardContent>
        </Card>

        <BrandIdentityCard />
      </div>

      <Card className="shadow-sm">
        <CardHeader>
          <CardTitle className="text-base">Onde ajustar</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2">
          {SETTINGS_SHORTCUTS.map(item => {
            const Icon = item.icon
            return (
              <Link
                key={item.segment}
                href={`${base}/${item.segment}`}
                className="flex items-center gap-3 rounded-xl border border-border/60 px-3 py-3 transition-colors hover:bg-muted/50"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{item.label}</span>
                  <span className="block text-xs text-muted-foreground">{item.hint}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </Link>
            )
          })}
        </CardContent>
      </Card>
    </div>
  )
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="whitespace-pre-line text-sm font-medium text-foreground">{value}</p>
    </div>
  )
}

function SegmentField({ slug, current }: { slug: string; current: TenantSegment }) {
  const { refresh } = useTenant()
  const router = useRouter()
  const [value, setValue] = useState<TenantSegment>(current)
  const [saving, setSaving] = useState(false)
  const [lastCurrent, setLastCurrent] = useState(current)
  // O clube foi relido (depois de salvar ou por outra aba): acompanha o valor gravado.
  if (current !== lastCurrent) {
    setLastCurrent(current)
    setValue(current)
  }

  async function save() {
    setSaving(true)
    const result = await updateTenantSegmentAction(slug, { segment: value })
    setSaving(false)
    if (!result.success) {
      toast.error('Não foi possível salvar o tipo de negócio', { description: result.error })
      return
    }
    toast.success('Tipo de negócio salvo', { description: TENANT_SEGMENT_LABELS[result.data.segment ?? value] })
    await refresh()
    router.refresh()
  }

  return (
    <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground">Tipo de negócio</p>
      <div className="flex items-center gap-2">
        <Select value={value} onValueChange={next => setValue(next as TenantSegment)} disabled={saving}>
          <SelectTrigger className="w-full max-w-56" aria-label="Tipo de negócio">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(TENANT_SEGMENT_LABELS) as TenantSegment[]).map(key => (
              <SelectItem key={key} value={key}>
                {TENANT_SEGMENT_LABELS[key]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" onClick={save} disabled={saving || value === current}>
          {saving ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Clínica libera o catálogo de serviços com preço particular e desconto por plano
      </p>
    </div>
  )
}
