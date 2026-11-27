'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CLINICAL_SPECIALTIES, parseBRL, type TenantService } from '@annetec/contracts'
import { FormDialog, FormField, FormRow } from '@/components/dashboard/form-dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { createServiceAction, updateServiceAction } from '@/lib/actions/servicos-api'

interface FormState {
  name: string
  specialty: string
  description: string
  price: string
  duration: string
  active: boolean
}

function initialState(service: TenantService | null): FormState {
  return {
    name: service?.name ?? '',
    specialty: service?.specialty ?? '',
    description: service?.description ?? '',
    price: service ? String(service.privatePrice).replace('.', ',') : '',
    duration: service?.durationMinutes ? String(service.durationMinutes) : '',
    active: service?.active ?? true,
  }
}

/** Criar ou editar um serviço do catálogo. `service = null` cria. */
export function ServiceDialog({
  slug,
  open,
  onOpenChange,
  service,
  nextSortOrder,
  onSaved,
}: {
  slug: string
  open: boolean
  onOpenChange: (open: boolean) => void
  service: TenantService | null
  nextSortOrder: number
  onSaved: (saved: TenantService) => void
}) {
  const [form, setForm] = useState<FormState>(() => initialState(service))
  const [errors, setErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (open) {
      setForm(initialState(service))
      setErrors({})
    }
  }, [open, service])

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm(previous => ({ ...previous, [key]: value }))
    setErrors(previous => {
      if (!previous[key]) return previous
      const next = { ...previous }
      delete next[key]
      return next
    })
  }

  async function submit(): Promise<string | void> {
    const local: Record<string, string> = {}
    const name = form.name.trim()
    if (name.length < 2) local.name = 'Informe o nome do serviço (mínimo 2 letras).'
    const price = parseBRL(form.price)
    if (price === null) local.price = 'Informe o preço particular.'
    else if (price < 0) local.price = 'O preço não pode ser negativo.'
    let duration: number | null = null
    if (form.duration.trim()) {
      duration = Number(form.duration.trim())
      if (!Number.isInteger(duration) || duration <= 0) local.duration = 'Use minutos inteiros, como 30.'
    }
    if (Object.keys(local).length > 0) {
      setErrors(local)
      return 'Revise os campos destacados.'
    }

    const body = {
      name,
      specialty: form.specialty.trim() || null,
      description: form.description.trim() || null,
      privatePrice: price as number,
      durationMinutes: duration,
      active: form.active,
    }
    const result = service
      ? await updateServiceAction(slug, service.id, body)
      : await createServiceAction(slug, { ...body, sortOrder: nextSortOrder })
    if (!result.success) {
      const fields: Record<string, string> = {}
      for (const [path, message] of Object.entries(result.fieldErrors ?? {})) {
        const key = path === 'privatePrice' ? 'price' : path === 'durationMinutes' ? 'duration' : path
        fields[key] = message
      }
      if (result.code === 'CONFLICT') fields.name = 'Já existe um serviço com esse nome.'
      setErrors(fields)
      return result.error
    }
    onSaved(result.data)
    toast.success(service ? 'Serviço atualizado' : 'Serviço criado', { description: result.data.name })
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={service ? 'Editar serviço' : 'Novo serviço'}
      description="Nome, especialidade e o preço particular. O preço com plano é definido em cada plano."
      submitLabel={service ? 'Salvar' : 'Criar serviço'}
      onSubmit={submit}
    >
      <FormField label="Nome" htmlFor="servico-name" error={errors.name} required>
        <Input
          id="servico-name"
          value={form.name}
          onChange={event => set('name', event.target.value)}
          placeholder="Ex.: Consulta cardiologia"
          maxLength={120}
          autoComplete="off"
          aria-invalid={errors.name ? true : undefined}
        />
      </FormField>
      <FormField
        label="Especialidade"
        htmlFor="servico-specialty"
        error={errors.specialty}
        hint="Escolha da lista ou escreva a sua."
      >
        <Input
          id="servico-specialty"
          list="servico-especialidades"
          value={form.specialty}
          onChange={event => set('specialty', event.target.value)}
          placeholder="Ex.: Cardiologia"
          autoComplete="off"
        />
        <datalist id="servico-especialidades">
          {CLINICAL_SPECIALTIES.map(item => (
            <option key={item} value={item} />
          ))}
        </datalist>
      </FormField>
      <FormField label="Descrição" htmlFor="servico-description" error={errors.description} hint="Uso interno. Não aparece no site nem no balcão">
        <Textarea
          id="servico-description"
          value={form.description}
          onChange={event => set('description', event.target.value)}
          rows={2}
          className="resize-y"
        />
      </FormField>
      <FormRow>
        <FormField label="Preço particular (R$)" htmlFor="servico-price" error={errors.price} required>
          <Input
            id="servico-price"
            inputMode="decimal"
            value={form.price}
            onChange={event => set('price', event.target.value)}
            placeholder="150,00"
            aria-invalid={errors.price ? true : undefined}
          />
        </FormField>
        <FormField label="Duração (minutos)" htmlFor="servico-duration" error={errors.duration}>
          <Input
            id="servico-duration"
            inputMode="numeric"
            value={form.duration}
            onChange={event => set('duration', event.target.value)}
            placeholder="30"
            aria-invalid={errors.duration ? true : undefined}
          />
        </FormField>
      </FormRow>
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2.5">
        <div>
          <p className="text-sm font-medium text-foreground">Ativo</p>
          <p className="text-xs text-muted-foreground">Inativo some da tabela dos planos e da comparação do site.</p>
        </div>
        <Switch checked={form.active} onCheckedChange={checked => set('active', checked)} aria-label="Serviço ativo" />
      </div>
    </FormDialog>
  )
}
