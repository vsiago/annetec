'use client'

import { Stethoscope } from 'lucide-react'
import type { MyClubMembership } from '@annetec/contracts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ServicesTable, usePublicServices } from '@/components/site/services-table'

/** Texto sem acento/caixa/espaços sobrando, para casar plano por nome. */
function norm(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
}

/**
 * "Sua tabela de serviços" no portal do associado: preço particular, preço no
 * plano da assinatura e a economia. O plano é casado por `subscription.planId`
 * e, só se faltar, pelo `planName`. Sem catálogo ou sem plano identificado, não
 * renderiza nada.
 */
export function ClientServicesTable({
  membership,
  tenantSlug,
}: {
  membership: MyClubMembership | null
  tenantSlug: string
}) {
  const { data } = usePublicServices(membership ? tenantSlug : undefined)
  if (!membership || !data) return null

  const { planId, planName } = membership.subscription
  // Com `planId` casa só por id (plano inativo/renomeado não pode cair num homônimo novo); por nome só sem `planId`.
  const plan = planId
    ? data.plans.find(item => item.id === planId)
    : planName
      ? data.plans.find(item => norm(item.name) === norm(planName))
      : undefined
  if (!plan) return null

  return (
    <Card className="border-0 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Stethoscope className="size-5 text-primary" aria-hidden="true" />
          Sua tabela de serviços
        </CardTitle>
        <CardDescription>O que cada atendimento custa no particular e no seu plano {plan.name}.</CardDescription>
      </CardHeader>
      <CardContent>
        <ServicesTable data={data} onlyPlanId={plan.id} />
      </CardContent>
    </Card>
  )
}
