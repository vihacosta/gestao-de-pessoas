import { describe, expect, it } from 'vitest'
import { avisoBancoHoras } from './bancoHoras'
import type { CartaoPontoSalvo, Funcionario } from './types'

const f = (id: string, extra: Partial<Funcionario> = {}): Funcionario => ({ id, nome: `Pessoa ${id}`, cpf: '', cargo: '', tipo: 'clt', dataAdmissao: '2024-01-01', salarios: [], ...extra })
const p = (id: string, mes: string, saldoTotal: number) => ({ id: `${id}-${mes}`, funcionarioId: id, mes, saldoTotal }) as unknown as CartaoPontoSalvo

describe('aviso do fechamento do banco de horas', () => {
  const pessoas = [f('a'), f('b'), f('c'), f('d', { dataDemissao: '2026-12-10' })]
  const pontos = [p('a', '2026-11', 90), p('b', '2026-11', -30), p('c', '2026-11', 600), p('d', '2026-11', 120), p('a', '2026-10', 999)]

  it('na folha de novembro avisa quem tem horas sobrando, do maior para o menor', () => {
    const a = avisoBancoHoras('2026-11', pessoas, pontos)!
    expect(a.mesFecha).toBe('2026-12')
    expect(a.fimDoBanco).toBe('2026-12-31')
    expect(a.comSaldo.map((x) => [x.funcionario.id, x.minutos])).toEqual([['c', 600], ['a', 90]])
  })
  it('vale também para maio (banco fecha em junho)', () => {
    expect(avisoBancoHoras('2026-05', pessoas, [])?.fimDoBanco).toBe('2026-06-30')
  })
  it('nos outros meses não avisa', () => {
    expect(avisoBancoHoras('2026-10', pessoas, pontos)).toBeNull()
    expect(avisoBancoHoras('2026-12', pessoas, pontos)).toBeNull()
  })
})
