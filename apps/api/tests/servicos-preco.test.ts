import {
  CLINICAL_SPECIALTIES,
  SUGGESTED_CLINIC_SERVICES,
  planServicePriceInput,
  resolveMemberPrice,
  savePlanServicePricesInput,
} from '@annetec/contracts'
import { describe, expect, it } from 'vitest'

/** Regra do preço do associado (`resolveMemberPrice`, contracts/annetec/servicos.ts). */
describe('resolveMemberPrice', () => {
  it('preço fixo do plano vence tudo; desconto efetivo derivado em 2 casas', () => {
    expect(resolveMemberPrice({ privatePrice: 250, memberPrice: 150, discountPercent: null, planDefaultDiscountPercent: 40 })).toEqual({
      memberPrice: 150,
      discountPercent: 40,
      savings: 100,
      source: 'member_price',
    })
    expect(resolveMemberPrice({ privatePrice: 90, memberPrice: 60 })).toEqual({
      memberPrice: 60,
      discountPercent: 33.33,
      savings: 30,
      source: 'member_price',
    })
  })

  it('desconto do serviço no plano vence o padrão do plano', () => {
    expect(resolveMemberPrice({ privatePrice: 150, discountPercent: 20, planDefaultDiscountPercent: 40 })).toEqual({
      memberPrice: 120,
      discountPercent: 20,
      savings: 30,
      source: 'discount_percent',
    })
  })

  it('sem nada no serviço, vale o desconto padrão do plano', () => {
    expect(resolveMemberPrice({ privatePrice: 150, planDefaultDiscountPercent: 30 })).toEqual({
      memberPrice: 105,
      discountPercent: 30,
      savings: 45,
      source: 'plan_default',
    })
  })

  it('sem padrão no plano: sem desconto', () => {
    expect(resolveMemberPrice({ privatePrice: 180, discountPercent: null, memberPrice: null, planDefaultDiscountPercent: null })).toEqual({
      memberPrice: 180,
      discountPercent: 0,
      savings: 0,
      source: 'plan_default',
    })
  })

  it('desconto 0 explícito no serviço anula o padrão do plano', () => {
    expect(resolveMemberPrice({ privatePrice: 100, discountPercent: 0, planDefaultDiscountPercent: 50 })).toMatchObject({
      memberPrice: 100,
      savings: 0,
      source: 'discount_percent',
    })
  })

  it('arredonda a 2 casas (centavos)', () => {
    expect(resolveMemberPrice({ privatePrice: 99.99, discountPercent: 15 })).toEqual({
      memberPrice: 84.99,
      discountPercent: 15,
      savings: 15,
      source: 'discount_percent',
    })
    expect(resolveMemberPrice({ privatePrice: 33.33, discountPercent: 12.5 }).memberPrice).toBe(29.16)
  })

  it('limites: preço fixo acima do particular vira o particular; desconto fora de 0–100 é contido', () => {
    expect(resolveMemberPrice({ privatePrice: 100, memberPrice: 130 })).toEqual({ memberPrice: 100, discountPercent: 0, savings: 0, source: 'member_price' })
    expect(resolveMemberPrice({ privatePrice: 100, discountPercent: 150 })).toMatchObject({ memberPrice: 0, discountPercent: 100, savings: 100 })
    expect(resolveMemberPrice({ privatePrice: 100, planDefaultDiscountPercent: -10 })).toMatchObject({ memberPrice: 100, discountPercent: 0 })
    expect(resolveMemberPrice({ privatePrice: 0, memberPrice: 0 })).toEqual({ memberPrice: 0, discountPercent: 0, savings: 0, source: 'member_price' })
  })
})

describe('schemas do catálogo', () => {
  it('desconto e preço fixo juntos são recusados; um só ou nenhum passa', () => {
    const serviceId = '00000000-0000-4000-8000-000000000001'
    expect(planServicePriceInput.safeParse({ serviceId, discountPercent: 10, memberPrice: 50 }).success).toBe(false)
    expect(planServicePriceInput.safeParse({ serviceId, discountPercent: 10 }).success).toBe(true)
    expect(planServicePriceInput.safeParse({ serviceId, memberPrice: 50, discountPercent: null }).success).toBe(true)
    expect(planServicePriceInput.safeParse({ serviceId, discountPercent: null, memberPrice: null }).success).toBe(true)
    expect(planServicePriceInput.safeParse({ serviceId, discountPercent: 101 }).success).toBe(false)
    expect(savePlanServicePricesInput.safeParse({ items: [{ serviceId }, { serviceId, discountPercent: 5 }] }).success).toBe(false)
  })

  it('sugestões: nomes únicos, preço positivo e especialidade da lista', () => {
    const nomes = SUGGESTED_CLINIC_SERVICES.map(s => s.name.toLowerCase())
    expect(new Set(nomes).size).toBe(nomes.length)
    expect(SUGGESTED_CLINIC_SERVICES.length).toBeGreaterThanOrEqual(16)
    for (const s of SUGGESTED_CLINIC_SERVICES) {
      expect(s.privatePrice).toBeGreaterThan(0)
      expect(CLINICAL_SPECIALTIES).toContain(s.specialty)
    }
  })
})
