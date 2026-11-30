import { describe, expect, it } from 'vitest'
import { aviso, cobrancaDoErro, explicacao, fimDoPeriodo, grupoDoErro, gruposDeErros, situacaoErro, type ErroFuncionario } from './descontoErros'

/** O sistema usa espaço sem quebra depois de "R$" */
const r = (s: string) => s.replace(/R\$ /g, 'R$ ')

let n = 0
const erro = (data: string, valor: number, extra: Partial<ErroFuncionario> = {}): ErroFuncionario => ({
  id: `e${String(++n).padStart(3, '0')}`, funcionarioId: 'maria', data, descricao: 'Quebra', valor, ...extra,
})

describe('aviso de cada erro', () => {
  const erro = (id: string, data: string, valor = 50, extra: Partial<ErroFuncionario> = {}): ErroFuncionario => ({ id, funcionarioId: 'f', data, descricao: '', valor, ...extra })
  const sit = (lista: ErroFuncionario[], id: string) => {
    const e = lista.find((x) => x.id === id)!
    return situacaoErro(grupoDoErro(gruposDeErros(lista, '2026-11-21'), id)!, e, lista)
  }

  it('primeiro erro não desconta', () => {
    expect(sit([erro('a', '2026-01-10')], 'a')).toEqual({ dias: undefined, desconta: false, texto: '1º erro: não desconta' })
  })
  it('o segundo erro desconta 90% do valor; o primeiro continua sem desconto', () => {
    const l = [erro('a', '2026-01-10'), erro('b', '2026-02-14')]
    expect(sit(l, 'b')).toEqual({ dias: 35, desconta: true, texto: '35 dias depois do erro anterior: desconta 90% do valor (10% de abatimento)' })
    expect(sit(l, 'a').desconta).toBe(false)
  })
  it('depois de 3 meses sem erro abre nova contagem e não desconta', () => {
    const s = sit([erro('a', '2026-01-10'), erro('b', '2026-05-10')], 'b')
    expect(s.desconta).toBe(false)
    expect(s.texto).toBe('120 dias depois do erro anterior: não desconta (nova contagem de 3 meses)')
  })
  it('erro único acima do limite desconta', () => {
    expect(sit([erro('a', '2026-01-10', 300)], 'a').desconta).toBe(true)
  })
  it('erro já pago não aparece como desconto a fazer', () => {
    const pago = { descontadoEm: '2026-03-05', valorDescontado: 45, pagamentoId: 'p' }
    const l = [erro('a', '2026-01-10', 50, pago), erro('b', '2026-02-14', 50, pago)]
    expect(sit(l, 'b')).toMatchObject({ dias: 35, desconta: false })
  })
})

describe('política de desconto por erros', () => {
  it('cobrança de cada erro', () => {
    expect(cobrancaDoErro(150, true)).toBe(0)
    expect(cobrancaDoErro(350, true)).toBe(150)
    expect(cobrancaDoErro(150, false)).toBe(135)
    expect(cobrancaDoErro(25, false)).toBe(22.5)
  })

  it('um único erro não é descontado', () => {
    const [g] = gruposDeErros([erro('2026-01-10', 150)], '2026-02-01')
    expect(g.desconto).toBe(0)
    expect(aviso(g)).toBe('não desconta (1º erro em 3 meses)')
    expect(g.aberto).toBe(true)
    expect(explicacao(g)).toContain('até 09/04/2026')
  })

  it('Maria: 150 + 50 + 25 → o 1º não é cobrado, desconta 45 + 22,50 = R$ 67,50', () => {
    const [g] = gruposDeErros([erro('2026-01-05', 150), erro('2026-02-03', 50), erro('2026-02-20', 25)], '2026-03-01')
    expect(g.total).toBe(225)
    expect(g.desconto).toBe(67.5)
    expect(aviso(g)).toBe(r('desconta R$ 67,50'))
    expect(explicacao(g)).toContain('1º erro, não cobrado')
  })

  it('o primeiro erro é o mais antigo, mesmo que seja o mais barato', () => {
    const [g] = gruposDeErros([erro('2026-01-05', 25), erro('2026-02-03', 150)], '2026-03-01')
    expect(g.desconto).toBe(135)
  })

  it('primeiro erro acima de 200 cobra o excedente, e os seguintes com abatimento', () => {
    const [g] = gruposDeErros([erro('2026-01-15', 350), erro('2026-02-01', 80)], '2026-02-10')
    expect(g.desconto).toBe(222) // 150 + 72
  })

  it('um erro de 350 desconta 150, mesmo sozinho', () => {
    const [g] = gruposDeErros([erro('2026-01-15', 350)], '2026-01-20')
    expect(g.desconto).toBe(150)
    expect(aviso(g)).toBe(r('desconta R$ 150,00'))
  })

  it('3 meses sem erro: vai até a véspera do mesmo dia, 3 meses depois do último erro', () => {
    expect(fimDoPeriodo('2026-01-10')).toBe('2026-04-09')
    const grupos = gruposDeErros([erro('2026-01-10', 80), erro('2026-04-09', 40)], '2026-05-01')
    expect(grupos).toHaveLength(1)
    expect(grupos[0].desconto).toBe(36)
  })

  it('cada erro novo empurra o fim do período: só recomeça depois de 3 meses sem erro', () => {
    // 10/01, 20/03 (menos de 3 meses do anterior) e 10/06 (menos de 3 meses de 20/03): mesmo período
    const grupos = gruposDeErros([erro('2026-01-10', 100), erro('2026-03-20', 100), erro('2026-06-10', 100)], '2026-06-15')
    expect(grupos).toHaveLength(1)
    expect(grupos[0]).toMatchObject({ desconto: 180, inicio: '2026-01-10', fim: '2026-09-09', aberto: true })
    // 10/01, 10/06 e 10/09: sempre 3 meses ou mais sem erro, então cada um abre um período
    expect(gruposDeErros([erro('2026-01-10', 100), erro('2026-06-10', 100), erro('2026-09-10', 100)], '2026-09-15')).toHaveLength(3)
  })

  it('erro depois de 3 meses sem nenhum erro abre um novo período e não é cobrado', () => {
    const grupos = gruposDeErros([erro('2026-01-10', 80), erro('2026-04-10', 40)], '2026-05-01')
    expect(grupos).toHaveLength(2)
    expect(grupos.map(aviso)).toEqual(['não desconta (1º erro em 3 meses)', 'não desconta (1º erro em 3 meses)'])
    expect(grupos[1].aberto).toBe(false)
    expect(explicacao(grupos[1])).toContain('não é descontado')
  })

  it('pagar não reinicia a contagem: o erro seguinte no mesmo período também é cobrado', () => {
    const pagos = { descontadoEm: '2026-02-28', valorDescontado: 18, pagamentoId: 'p' }
    const grupos = gruposDeErros([erro('2026-01-10', 100, pagos), erro('2026-02-05', 20, pagos), erro('2026-03-01', 90)], '2026-03-05')
    expect(grupos).toHaveLength(2)
    const [aberto, pago] = grupos
    expect(aberto).toMatchObject({ pago: false, desconto: 81 })
    expect(aviso(aberto)).toBe(r('desconta R$ 81,00'))
    expect(pago.pago).toBe(true)
    expect(aviso(pago)).toBe(r('descontado R$ 18,00 em 28/02/2026'))
  })
})
