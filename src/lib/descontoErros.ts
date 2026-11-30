/**
 * Política de desconto por erros (regra decidida em 30/11/2026, no lugar da média da planilha):
 * - O primeiro erro abre um período e não é cobrado. Se ele passar de R$ 200, cobra só o que passar de 200.
 * - Do 2º erro em diante, no mesmo período, cada erro é cobrado pelo valor com 10% de abatimento (90% do valor).
 * - O período só termina depois de 3 meses seguidos sem nenhum erro: cada erro novo empurra o fim
 *   para 3 meses depois dele. O pagamento não reinicia a contagem.
 *   Terminado o período, o próximo erro abre um novo período (e volta a não ser cobrado).
 */
import { addDays, addMonths, differenceInCalendarDays } from 'date-fns'
import { brl, d, dataBR, iso } from './clt'

/** Quebra ou erro lançado para um funcionário (tabela "erros") */
export interface ErroFuncionario {
  id: string
  funcionarioId: string
  data: string
  descricao: string
  valor: number
  /** Data em que o desconto foi feito (marca o erro como pago) */
  descontadoEm?: string
  /** Quanto foi descontado no total, no grupo de erros pago junto */
  valorDescontado?: number
  /** Identifica os erros pagos juntos (mesmo desconto) */
  pagamentoId?: string
}

export const LIMITE = 200
export const MESES = 3
/** Abatimento sobre o valor dos erros cobrados (do 2º em diante) */
export const ABATIMENTO = 0.1

export interface GrupoErros {
  erros: ErroFuncionario[]
  /** Começo (primeiro erro) e fim do período: véspera de completar 3 meses sem erro depois do último erro */
  inicio: string
  fim: string
  /** Primeiro erro do período (não cobrado, salvo o que passar de R$ 200) */
  primeiroId: string
  total: number
  /** Período ainda não terminou: outro erro até `fim` também será cobrado */
  aberto: boolean
  /** Já descontado (todos os erros marcados como pagos juntos) */
  pago: boolean
  descontadoEm?: string
  /** Valor a descontar (ou descontado, se pago). 0 = não desconta */
  desconto: number
}

const centavos = (v: number) => Math.round(v * 100) / 100

/** Quanto cobrar de um erro: o 1º do período só no que passar de R$ 200; os seguintes, com 10% de abatimento */
export const cobrancaDoErro = (valor: number, primeiroDoPeriodo: boolean) =>
  centavos(primeiroDoPeriodo ? Math.max(0, valor - LIMITE) : valor * (1 - ABATIMENTO))

/** Último dia antes de completar 3 meses sem erro depois de `data` (ex.: 10/01 → 09/04) */
export const fimDoPeriodo = (inicio: string) => iso(addDays(addMonths(d(inicio), MESES), -1))

const ordem = (a: ErroFuncionario, b: ErroFuncionario) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id)

/**
 * Agrupa os erros de uma pessoa em períodos de 3 meses e calcula o desconto.
 * Em cada período: um grupo por pagamento já feito e um grupo com o que ainda não foi pago. Mais recentes primeiro.
 */
export function gruposDeErros(erros: ErroFuncionario[], hoje: string): GrupoErros[] {
  const ordenados = [...erros].sort(ordem)
  const periodos: ErroFuncionario[][] = []
  for (const e of ordenados) {
    const atual = periodos[periodos.length - 1]
    // continua no mesmo período se o erro veio antes de completar 3 meses do erro anterior
    if (atual && e.data <= fimDoPeriodo(atual[atual.length - 1].data)) atual.push(e)
    else periodos.push([e])
  }

  const grupos: GrupoErros[] = []
  for (const periodo of periodos) {
    const inicio = periodo[0].data
    const fim = fimDoPeriodo(periodo[periodo.length - 1].data)
    const primeiroId = periodo[0].id
    const montar = (lista: ErroFuncionario[], pago: boolean): GrupoErros => {
      const calculado = centavos(lista.reduce((s, e) => s + cobrancaDoErro(e.valor, e.id === primeiroId), 0))
      return {
        erros: lista,
        inicio,
        fim,
        primeiroId,
        total: centavos(lista.reduce((s, e) => s + e.valor, 0)),
        aberto: !pago && hoje <= fim,
        pago,
        descontadoEm: pago ? lista[0].descontadoEm : undefined,
        desconto: pago ? lista[0].valorDescontado ?? calculado : calculado,
      }
    }
    const pagos = new Map<string, ErroFuncionario[]>()
    for (const e of periodo) if (e.descontadoEm) {
        const k = e.pagamentoId ?? e.descontadoEm
        pagos.set(k, [...(pagos.get(k) ?? []), e])
      }
    for (const lista of pagos.values()) grupos.push(montar(lista, true))
    const abertos = periodo.filter((e) => !e.descontadoEm)
    if (abertos.length) grupos.push(montar(abertos, false))
  }

  return grupos.sort((a, b) => b.inicio.localeCompare(a.inicio) || Number(a.pago) - Number(b.pago))
}

/** Grupo em que um erro caiu */
export const grupoDoErro = (grupos: GrupoErros[], erroId: string) => grupos.find((g) => g.erros.some((e) => e.id === erroId))

export interface SituacaoErro {
  /** Dias desde o erro anterior da pessoa (vazio no primeiro erro) */
  dias?: number
  /** Este erro entra num desconto ainda não feito */
  desconta: boolean
  texto: string
}

/** Diz, para um erro, a distância do erro anterior e se ele gera desconto. Ex.: "35 dias depois do erro anterior: desconta 90% do valor" */
export function situacaoErro(g: GrupoErros, e: ErroFuncionario, todos: ErroFuncionario[]): SituacaoErro {
  const anterior = todos
    .filter((x) => x.id !== e.id && (x.data < e.data || (x.data === e.data && x.id < e.id)))
    .sort(ordem)
    .pop()
  const dias = anterior ? differenceInCalendarDays(d(e.data), d(anterior.data)) : undefined
  const quando = dias === undefined ? '1º erro' : dias === 0 ? 'Mesmo dia do erro anterior' : `${dias} ${dias === 1 ? 'dia' : 'dias'} depois do erro anterior`
  if (g.pago) return { dias, desconta: false, texto: `${quando}: já descontado` }
  if (e.id !== g.primeiroId) return { dias, desconta: true, texto: `${quando}: desconta 90% do valor (10% de abatimento)` }
  if (e.valor > LIMITE) return { dias, desconta: true, texto: `${quando}: desconta o que passa de ${brl(LIMITE)}` }
  return { dias, desconta: false, texto: anterior ? `${quando}: não desconta (nova contagem de 3 meses)` : '1º erro: não desconta' }
}

/** Aviso curto: "não desconta (1º erro em 3 meses)", "desconta R$ 75,00", "descontado R$ 75,00 em 10/03/2026" */
export function aviso(g: GrupoErros): string {
  if (g.pago) return `descontado ${brl(g.desconto)}${g.descontadoEm ? ` em ${dataBR(g.descontadoEm)}` : ''}`
  if (g.desconto === 0) return g.erros.length === 1 && g.erros[0].id === g.primeiroId ? 'não desconta (1º erro em 3 meses)' : 'não desconta'
  return `desconta ${brl(g.desconto)}`
}

/** Explicação da conta, em uma frase */
export function explicacao(g: GrupoErros): string {
  const qtd = g.erros.length
  if (g.pago) return `${qtd} ${qtd === 1 ? 'erro' : 'erros'}: ${g.erros.map((e) => brl(e.valor)).join(' + ')} = ${brl(g.total)}.`
  const proximos = g.aberto ? ` Outro erro até ${dataBR(g.fim)} também será cobrado (e adia o fim da contagem).` : ''
  if (qtd === 1 && g.erros[0].id === g.primeiroId) {
    if (g.total > LIMITE) return `Erro de ${brl(g.total)}, acima de ${brl(LIMITE)}: desconta só o que passa de ${brl(LIMITE)}.${proximos}`
    return g.aberto ? `Primeiro erro do período: não é cobrado.${proximos}` : `Único erro no período de ${dataBR(g.inicio)} a ${dataBR(g.fim)}: não é descontado.`
  }
  const partes = g.erros.map((e) => {
    if (e.id !== g.primeiroId) return `90% de ${brl(e.valor)}`
    return e.valor > LIMITE ? `${brl(e.valor - LIMITE)} (1º erro, só o que passa de ${brl(LIMITE)})` : `${brl(0)} (1º erro, não cobrado)`
  })
  return `Do 2º erro em diante, cada erro é cobrado com 10% de abatimento: ${partes.join(' + ')} = ${brl(g.desconto)}.${proximos}`
}
