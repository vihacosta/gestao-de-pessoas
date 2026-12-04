/**
 * O banco de horas fecha em junho e em dezembro. Na folha de maio e de novembro (e no painel durante junho e dezembro),
 * avisa quem ainda tem horas sobrando, para combinar de tirar essas horas antes do fechamento.
 */
import { addMonths, endOfMonth, format } from 'date-fns'
import { d, iso } from './clt'
import type { CartaoPontoSalvo, Funcionario } from './types'

/** Meses em que o banco de horas fecha */
export const MESES_FECHAMENTO_BANCO = [6, 12]

export interface AvisoBancoHoras {
  /** Mês em que o banco fecha (yyyy-MM) */
  mesFecha: string
  /** Último dia do banco (yyyy-mm-dd) */
  fimDoBanco: string
  /** Mês do cartão ponto usado para o saldo */
  mesSaldo: string
  /** Quem tem horas a mais, do maior saldo para o menor (minutos) */
  comSaldo: { funcionario: Funcionario; minutos: number }[]
}

/** Na folha de `mesFolha`: se o mês seguinte fecha o banco, quem tem horas sobrando; senão, null */
export function avisoBancoHoras(mesFolha: string, funcionarios: Funcionario[], pontos: CartaoPontoSalvo[]): AvisoBancoHoras | null {
  const mesFecha = format(addMonths(d(`${mesFolha}-01`), 1), 'yyyy-MM')
  if (!MESES_FECHAMENTO_BANCO.includes(Number(mesFecha.slice(5, 7)))) return null
  const fimDoBanco = iso(endOfMonth(d(`${mesFecha}-01`)))
  const comSaldo = funcionarios
    .filter((f) => f.tipo !== 'socio' && (!f.dataDemissao || f.dataDemissao > fimDoBanco))
    .map((f) => ({ funcionario: f, minutos: pontos.find((p) => p.funcionarioId === f.id && p.mes === mesFolha)?.saldoTotal ?? 0 }))
    .filter((x) => x.minutos > 0)
    .sort((a, b) => b.minutos - a.minutos)
  return { mesFecha, fimDoBanco, mesSaldo: mesFolha, comSaldo }
}
