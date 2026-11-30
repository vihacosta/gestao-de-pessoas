import { describe, expect, it } from 'vitest'
import { bonusDoMes } from './bonus'
import type { Ausencia, CartaoPontoSalvo, ConfigEmpresa, Funcionario } from './types'

const cfg: ConfigEmpresa = { id: 'empresa', valorBonus: 100, bonusLimiteDia: 4, bonusLimiteMes: 4, diasExperiencia: 90 }
const ana: Funcionario = { id: 'a', nome: 'Ana', cpf: '', cargo: '', tipo: 'clt', dataAdmissao: '2025-01-06', salarios: [] }

let n = 0
const aus = (over: Partial<Ausencia>): Ausencia => ({ id: String(n++), funcionarioId: 'a', tipo: 'atraso', inicio: '2026-10-05', fim: '2026-10-05', ...over })
const mes = (a: Ausencia[]) => bonusDoMes(ana, a, '2026-10', cfg)

describe('bônus por assiduidade', () => {
  it('sem ocorrências recebe o valor configurado', () => {
    expect(mes([])).toMatchObject({ status: 'recebe', valor: 100 })
  })

  it('experiência: só a partir do mês seguinte ao fim', () => {
    const nova = { ...ana, dataAdmissao: '2026-08-10' } // experiência até 07/11/2026
    expect(bonusDoMes(nova, [], '2026-11', cfg).status).toBe('experiencia')
    expect(bonusDoMes(nova, [], '2026-12', cfg).status).toBe('recebe')
  })

  it('meio período sem banco perde, mesmo compensando depois', () => {
    expect(mes([aus({ tipo: 'falta_injustificada', horas: 4 })]).status).toBe('perde')
    expect(mes([aus({ tipo: 'falta_injustificada', horas: 4, horasCompensadas: 1 })]).status).toBe('perde')
    expect(mes([aus({ tipo: 'falta_injustificada', horas: 4, horasCompensadas: 4 })]).status).toBe('perde')
  })

  it('meio período coberto pelo banco de horas que já existia não perde', () => {
    expect(mes([aus({ tipo: 'falta_injustificada', horas: 4, horasBanco: 4 })]).status).toBe('recebe')
    // cobertura parcial: só perde se ficar devendo 4h ou mais
    expect(mes([aus({ tipo: 'falta_injustificada', horas: 4, horasBanco: 2 })])).toMatchObject({ status: 'recebe', horasNaoCompensadas: 2 })
    expect(mes([aus({ tipo: 'falta_injustificada', horas: 5, horasBanco: 2 })])).toMatchObject({ status: 'recebe', horasNaoCompensadas: 3 })
    const r = mes([aus({ tipo: 'falta_injustificada', horas: 5, horasBanco: 1 })])
    expect(r.status).toBe('perde')
    expect(r.motivos[0]).toContain('o banco cobriu 1h')
    // o banco nunca cobre atestado, nem em registro antigo com horas do banco
    expect(mes([aus({ tipo: 'atestado', horas: 4, horasBanco: 4 })]).status).toBe('perde')
    // a sobra soma com outros atrasos do mês
    expect(mes([aus({ tipo: 'falta_injustificada', horas: 5, horasBanco: 2 }), aus({ horas: 1, inicio: '2026-10-06', fim: '2026-10-06' })]).status).toBe('perde')
  })

  it('atrasos pequenos: perde só se a soma não compensada chegar a 4h', () => {
    const tres = [aus({ horas: 0.5 }), aus({ horas: 0.5, inicio: '2026-10-06', fim: '2026-10-06' }), aus({ horas: 0.5, inicio: '2026-10-07', fim: '2026-10-07' })]
    expect(mes(tres).status).toBe('recebe')
    const cinco = [aus({ horas: 2 }), aus({ horas: 3, inicio: '2026-10-06', fim: '2026-10-06' })]
    expect(mes(cinco).status).toBe('perde')
    const compensou = [aus({ horas: 2, horasCompensadas: 1 }), aus({ horas: 3, inicio: '2026-10-06', fim: '2026-10-06', horasCompensadas: 1 })]
    expect(mes(compensou)).toMatchObject({ status: 'recebe', horasNaoCompensadas: 3 })
  })

  it('casamento não conta; licença conta', () => {
    expect(mes([aus({ tipo: 'casamento', fim: '2026-10-07' })]).status).toBe('recebe')
    expect(mes([aus({ tipo: 'licenca_paternidade', fim: '2026-10-09' })]).status).toBe('perde')
  })

  it('no cartão, licença faz perder e casamento lançado à mão não conta', () => {
    const dia = (data: string, faltas: number, rotulo?: string) => ({ data, faltas, extras: 0, batidas: [], cargaHoraria: 528, trabalhado: 528 - faltas, rotulo })
    const cartao = (dias: ReturnType<typeof dia>[]) =>
      ({ id: 'c', funcionarioId: 'a', mes: '2026-10', nomeNoCartao: 'Ana', dias, saldoAnterior: 0, saldoTotal: 0, caminho: '', importadoEm: '' }) as unknown as CartaoPontoSalvo
    const lic = bonusDoMes(ana, [], '2026-10', cfg, cartao([dia('2026-10-05', 0, 'Licença-paternidade')]))
    expect(lic.status).toBe('perde')
    expect(lic.motivos[0]).toContain('Licença-paternidade')
    const casou = bonusDoMes(ana, [aus({ tipo: 'casamento', fim: '2026-10-07' })], '2026-10', cfg, cartao([dia('2026-10-05', 528), dia('2026-10-06', 528), dia('2026-10-07', 528)]))
    expect(casou.status).toBe('recebe')
  })

  it('atestado e falta justificada contam; falecimento não', () => {
    expect(mes([aus({ tipo: 'atestado' })]).status).toBe('perde')
    expect(mes([aus({ tipo: 'falta_justificada' })]).status).toBe('perde')
    expect(mes([aus({ tipo: 'falecimento', fim: '2026-10-06' })]).status).toBe('recebe')
  })

  it('ocorrências de outros meses não contam', () => {
    expect(mes([aus({ tipo: 'atestado', inicio: '2026-09-29', fim: '2026-09-30' })]).status).toBe('recebe')
  })

  describe('marcação "Usou banco de horas"', () => {
    const marca = (data: string, funcionarioId = 'a') => ({ funcionarioId, data, usoBanco: true })
    const dia = (data: string, faltas: number, extras = 0) => ({ data, faltas, extras, batidas: [], cargaHoraria: 528, trabalhado: 528 - faltas })
    const cartao = (dias: ReturnType<typeof dia>[], saldoAnterior = 0) =>
      ({ id: 'c', funcionarioId: 'a', mes: '2026-10', nomeNoCartao: 'Ana', dias, saldoAnterior, saldoTotal: 0, caminho: '', importadoEm: '' }) as unknown as CartaoPontoSalvo

    it('protege falta lançada à mão', () => {
      const falta = [aus({ tipo: 'falta_injustificada', horas: 4 })]
      expect(bonusDoMes(ana, falta, '2026-10', cfg, undefined, [marca('2026-10-05')])).toMatchObject({ status: 'recebe', horasNaoCompensadas: 0 })
    })

    it('não vale para outra pessoa, outro dia ou atestado', () => {
      const falta = [aus({ tipo: 'falta_injustificada', horas: 4 })]
      expect(bonusDoMes(ana, falta, '2026-10', cfg, undefined, [marca('2026-10-05', 'b')]).status).toBe('perde')
      expect(bonusDoMes(ana, falta, '2026-10', cfg, undefined, [marca('2026-10-06')]).status).toBe('perde')
      expect(bonusDoMes(ana, [aus({ tipo: 'atestado' })], '2026-10', cfg, undefined, [marca('2026-10-05')]).status).toBe('perde')
    })

    it('no cartão, com saldo suficiente, protege sem aviso', () => {
      const r = bonusDoMes(ana, [], '2026-10', cfg, cartao([dia('2026-10-05', 300)], 300), [marca('2026-10-05')])
      expect(r).toMatchObject({ status: 'recebe', avisos: [], horasNaoCompensadas: 0 })
    })

    it('no cartão, com saldo menor, mantém o bônus se ficar devendo menos de 4h e avisa para conferir', () => {
      // exemplo da Joana: 2h no banco, falta de 5h → 3h devidas
      const r = bonusDoMes(ana, [], '2026-10', cfg, cartao([dia('2026-10-05', 300)], 120), [marca('2026-10-05')])
      expect(r).toMatchObject({ status: 'recebe', horasNaoCompensadas: 3 })
      expect(r.avisos[0]).toContain('Uso do banco marcado em 05/10')
      expect(r.avisos[0]).toContain('ficaram 3h devidas')
    })

    it('no cartão, perde se ficar devendo 4h ou mais no dia', () => {
      const r = bonusDoMes(ana, [], '2026-10', cfg, cartao([dia('2026-10-05', 300)], 60), [marca('2026-10-05')])
      expect(r.status).toBe('perde')
      expect(r.motivos[0]).toContain('ficaram 4h devidas')
    })

    it('no cartão, a sobra soma com outros atrasos do mês', () => {
      const dias = [dia('2026-10-05', 300), dia('2026-10-07', 60)]
      const r = bonusDoMes(ana, [], '2026-10', cfg, cartao(dias, 120), [marca('2026-10-05')])
      expect(r).toMatchObject({ status: 'perde', horasNaoCompensadas: 4 })
    })

    it('o saldo usado no dia marcado não cobre outra ausência', () => {
      const dias = [dia('2026-10-05', 180), dia('2026-10-06', 240)]
      const r = bonusDoMes(ana, [], '2026-10', cfg, cartao(dias, 180), [marca('2026-10-05')])
      expect(r.status).toBe('perde')
      expect(r.motivos.join(' ')).toContain('06/10')
    })
  })
})
