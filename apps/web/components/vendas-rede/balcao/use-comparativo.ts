'use client'

import { useCallback, useEffect, useState } from 'react'
import type { ServicesComparison } from '@annetec/contracts'
import { safeAction } from '@/components/contratar/hooks'
import { getPublicServicesComparisonAction } from '@/lib/actions/servicos-api'

export type EstadoComparativo = {
  /** `null` enquanto carrega ou quando deu erro. */
  dados: ServicesComparison | null
  carregando: boolean
  erro: string | null
  recarregar: () => void
}

/** Carrega o catálogo × planos uma vez por tela (sem polling). */
export function useComparativo(slug: string): EstadoComparativo {
  const [dados, setDados] = useState<ServicesComparison | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    if (!slug) return
    setCarregando(true)
    setErro(null)
    const res = await safeAction(() => getPublicServicesComparisonAction(slug))
    if (res.success) setDados(res.data)
    else setErro(res.error)
    setCarregando(false)
  }, [slug])

  useEffect(() => {
    void carregar()
  }, [carregar])

  return { dados, carregando, erro, recarregar: () => void carregar() }
}
