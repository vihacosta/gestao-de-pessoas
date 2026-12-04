import { describe, expect, it } from 'vitest'
import type { Aquisicao } from './aquisicoes'
import type { ErroFuncionario } from './descontoErros'
import { emailContabilidade, idRegistroFolha, linhasPlanilhaFolha, montarFolha, somaFolha, textoHoras, type RegistroFolha } from './folha'
import type { CartaoPontoSalvo, ConfigEmpresa, DocumentoGuardado, Funcionario } from './types'

const func = (p: Partial<Funcionario> = {}): Funcionario => ({
  id: 'a',
  nome: 'Pessoa Teste',
  cpf: '',
  cargo: 'Cargo',
  tipo: 'clt',
  dataAdmissao: '2020-01-01',
  salarios: [{ data: '2020-01-01', valor: 2000 }],
  ...p,
})
const config: ConfigEmpresa = { id: 'empresa', valorBonus: 100, bonusLimiteDia: 4, bonusLimiteMes: 4, diasExperiencia: 90, valorAlimentacao: 110 }
const base = { mes: '2026-10', registros: [] as RegistroFolha[], erros: [] as ErroFuncionario[], aquisicoes: [] as Aquisicao[], ausencias: [], pontos: [] as unknown as CartaoPontoSalvo[], marcas: [], config, hoje: '2026-11-21' }
const uma = (extra: Partial<typeof base> = {}, f = func()) => montarFolha({ ...base, ...extra, ativos: [f] }).linhas[0]

describe('folha do mês', () => {
  it('salário total segue a fórmula da planilha', () => {
    const registros = [{ id: idRegistroFolha('a', '2026-10'), mes: '2026-10', funcionarioId: 'a', comissao: 50 }]
    const l = uma({ registros }, func({ beneficioCultura: 140 }))
    expect(l.descontoVA).toBe(22)
    expect(l.mobilidade).toBe(100)
    // 2000 + 100 + 140 + 110 - 22 + 50
    expect(l.salarioTotal).toBe(2378)
  })

  it('compras, erros e adiantamento aparecem, mas não mudam o salário total', () => {
    const aquisicoes: Aquisicao[] = [{ id: 'c', funcionarioId: 'a', data: '2026-09-01', produto: 'x', parcelas: [{ data: '2026-10-05', valor: 40, paga: false }, { data: '2026-11-05', valor: 40, paga: false }] }]
    const erros: ErroFuncionario[] = [
      { id: 'e1', funcionarioId: 'a', data: '2026-09-10', descricao: '', valor: 100 },
      { id: 'e2', funcionarioId: 'a', data: '2026-10-15', descricao: '', valor: 50 },
    ]
    const registros = [{ id: idRegistroFolha('a', '2026-10'), mes: '2026-10', funcionarioId: 'a', adiantamento: 200 }]
    const l = uma({ aquisicoes, erros, registros })
    expect(l).toMatchObject({ compras: 40, erros: 45, errosPendentes: true, adiantamento: 200, descontos: 285 })
    expect(l.salarioTotal).toBe(2188)
  })

  it('erro já descontado fica só no mês do desconto', () => {
    // descontado no salário pago em 05/09: folha de agosto
    const pago = { descontadoEm: '2026-09-05', valorDescontado: 75, pagamentoId: 'p' }
    const erros: ErroFuncionario[] = [
      { id: 'e1', funcionarioId: 'a', data: '2026-06-10', descricao: '', valor: 100, ...pago },
      { id: 'e2', funcionarioId: 'a', data: '2026-07-15', descricao: '', valor: 50, ...pago },
    ]
    expect(uma({ erros, mes: '2026-08' }).erros).toBe(75)
    expect(uma({ erros }).erros).toBe(0)
  })

  it('desconto de erro ainda não feito não entra em mês antigo', () => {
    const erros: ErroFuncionario[] = [
      { id: 'e1', funcionarioId: 'a', data: '2026-03-10', descricao: '', valor: 100 },
      { id: 'e2', funcionarioId: 'a', data: '2026-04-15', descricao: '', valor: 50 },
    ]
    expect(uma({ erros, mes: '2026-05' }).erros).toBe(0)
    expect(uma({ erros }).erros).toBe(45)
  })

  it('parcela paga no começo de novembro é da folha de outubro, não da de novembro', () => {
    const aquisicoes: Aquisicao[] = [{ id: 'c', funcionarioId: 'a', data: '2026-09-04', produto: 'x', parcelas: [{ data: '2026-10-06', valor: 128.61, paga: true }, { data: '2026-11-06', valor: 128.61, paga: true }] }]
    expect(uma({ aquisicoes, mes: '2026-10' }).compras).toBe(128.61)
    expect(uma({ aquisicoes, mes: '2026-11' }).compras).toBe(0)
  })

  it('parcela atrasada é avisada à parte', () => {
    const aquisicoes: Aquisicao[] = [{ id: 'c', funcionarioId: 'a', data: '2026-08-01', produto: 'x', parcelas: [{ data: '2026-09-05', valor: 30, paga: false }] }]
    expect(uma({ aquisicoes })).toMatchObject({ compras: 0, comprasAtrasadas: 30 })
  })
})

describe('vale transporte', () => {
  it('vem do "Usa vale transporte" da ficha', () => {
    expect(uma({}, func({ usaValeTransporte: true })).recebeVT).toBe(true)
    expect(uma({}, func({ usaValeTransporte: false })).recebeVT).toBe(false)
    expect(uma().recebeVT).toBeUndefined()
  })
  it('cartão do VT já enviado conta como Sim, igual na ficha', () => {
    const documentos = [{ id: 'd', funcionarioId: 'a', categoria: 'pessoal', tipoPessoal: 'vale_transporte' }] as unknown as DocumentoGuardado[]
    expect(uma({ documentos } as never).recebeVT).toBe(true)
  })
  it('o Sim/Não mudado no mês vale só para aquele mês', () => {
    const r = (v: boolean) => [{ id: idRegistroFolha('a', '2026-10'), mes: '2026-10', funcionarioId: 'a', recebeVT: v }]
    expect(uma({ registros: r(true) }, func({ usaValeTransporte: false }))).toMatchObject({ recebeVT: true, vtMudadoNoMes: true })
    expect(uma({ registros: r(false) }).recebeVT).toBe(false)
  })
})

describe('horas e planilha', () => {
  it('formata como na planilha', () => {
    expect(textoHoras(-258)).toBe('(04:18)')
    expect(textoHoras(1903)).toBe('31:43')
  })
  it('planilha traz colunas, linha e totais', () => {
    const { linhas } = montarFolha({ ...base, ativos: [func(), func({ id: 'b', nome: 'Outra Pessoa' })] })
    expect(somaFolha(linhas, 'salario')).toBe(4000)
    const p = linhasPlanilhaFolha(linhas, 'Outubro de 2026')
    expect(p[2][0]).toBe('COLABORADOR')
    expect(p[3][0]).toBe('Outra Pessoa')
    expect(p[3][4]).toBe('')
    expect(p[p.length - 1][0]).toBe('TOTAL')
    expect(p[2].length).toBe(p[3].length)
  })
})

describe('e-mail para a contabilidade', () => {
  it('lista só o que muda, e as horas só quando forem descontadas', () => {
    const registros: RegistroFolha[] = [
      { id: idRegistroFolha('a', '2026-10'), mes: '2026-10', funcionarioId: 'a', recebeVT: true, adiantamento: 200, descontarHoras: true },
      { id: idRegistroFolha('b', '2026-10'), mes: '2026-10', funcionarioId: 'b', descontarHoras: false },
    ]
    const pontos = [
      { id: 'a-2026-10', funcionarioId: 'a', mes: '2026-10', saldoTotal: -258, dias: [], saldoAnterior: 0 },
      { id: 'b-2026-10', funcionarioId: 'b', mes: '2026-10', saldoTotal: -60, dias: [], saldoAnterior: 0 },
    ] as unknown as CartaoPontoSalvo[]
    const { linhas } = montarFolha({ ...base, registros, pontos, ativos: [func(), func({ id: 'b', nome: 'Outra Pessoa' })] })
    const { assunto, corpo } = emailContabilidade(linhas, 'Outubro de 2026')
    expect(assunto).toBe('Folha de pagamento - Outubro de 2026')
    expect(corpo).toContain('- Vale transporte: SIM')
    expect(corpo).toContain('- Adiantamento: R$ 200,00')
    expect(corpo).toContain('- Horas a descontar: 04:18')
    expect(corpo).not.toContain('01:00')
    expect(corpo).toContain('Sem descontos ou alterações: Outra Pessoa.')
  })
})

describe('pagar horas', () => {
  it('horas a mais marcadas para pagar vão para o e-mail e para a planilha', () => {
    const registros: RegistroFolha[] = [{ id: idRegistroFolha('a', '2026-10'), mes: '2026-10', funcionarioId: 'a', pagarHoras: true }]
    const pontos = [{ id: 'a-2026-10', funcionarioId: 'a', mes: '2026-10', saldoTotal: 1903, dias: [], saldoAnterior: 0 }] as unknown as CartaoPontoSalvo[]
    const { linhas } = montarFolha({ ...base, registros, pontos, ativos: [func()] })
    expect(emailContabilidade(linhas, 'Outubro de 2026').corpo).toContain('- Horas extras a pagar: 31:43')
    expect(linhasPlanilhaFolha(linhas, 'Outubro de 2026')[3][8]).toBe('PAGAR')
  })
})
