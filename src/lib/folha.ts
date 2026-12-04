/**
 * Folha do mês, dentro do Fechamento mensal, com as colunas da aba "FOLHA DE PAGAMENTO" da planilha.
 * SALÁRIO TOTAL segue a fórmula da planilha: bruto + mobilidade + cultura + alimentação − desconto do vale + comissão.
 * Compras, erros, adiantamento, vale transporte (só Sim/Não) e horas aparecem à parte e não mudam esse total, como na planilha.
 */
import { addMonths, endOfMonth, format } from 'date-fns'
import { xlsx, linhasCartao } from './beneficios'
import type { MarcaBanco } from './bonus'
import { d, iso, salarioEm } from './clt'
import { folhaDaData, type Aquisicao } from './aquisicoes'
import { gruposDeErros, type ErroFuncionario } from './descontoErros'
import { usaValeTransporte } from './documentosPessoais'
import type { Ausencia, CartaoPontoSalvo, ConfigEmpresa, DocumentoGuardado, Funcionario } from './types'

/** O que é digitado na folha. Por pessoa: id `${funcionarioId}-${mes}`. */
export interface RegistroFolha {
  id: string
  mes: string
  funcionarioId?: string
  /** Sim/Não mudado só neste mês; vazio = vale o "Usa vale transporte" da ficha */
  recebeVT?: boolean
  descontarHoras?: boolean
  /** Pagar as horas a mais (saldo positivo) */
  pagarHoras?: boolean
  comissao?: number
  adiantamento?: number
  obs?: string
}

/** Desconto do vale alimentação: 20% do valor fixo (R$ 22 sobre R$ 110, como na planilha) */
export const PERCENTUAL_DESCONTO_VA = 0.2

const centavos = (v: number) => Math.round(v * 100) / 100

export const idRegistroFolha = (funcionarioId: string, mes: string) => `${funcionarioId}-${mes}`

/** Minutos → "(04:18)" para horas devidas e "31:43" para horas a mais */
export function textoHoras(min: number) {
  const a = Math.abs(min)
  const t = `${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`
  return min < 0 ? `(${t})` : t
}

export interface LinhaFolha {
  funcionario: Funcionario
  salario: number
  compras: number
  /** Parcelas de meses anteriores que continuam sem pagar (não somam em `compras`) */
  comprasAtrasadas: number
  erros: number
  /** O valor de erros ainda não foi marcado como descontado */
  errosPendentes: boolean
  /** Vale transporte no mês: vem da ficha, a não ser que tenha sido mudado na folha (vazio = a ficha não diz) */
  recebeVT?: boolean
  /** O Sim/Não do mês é diferente da ficha */
  vtMudadoNoMes: boolean
  descontoVA: number
  adiantamento: number
  /** Saldo do cartão ponto em minutos (vazio = sem cartão no mês) */
  horas?: number
  descontarHoras: boolean
  pagarHoras: boolean
  comissao: number
  mobilidade: number
  cultura: number
  alimentacao: number
  obs: string
  /** Fórmula da planilha */
  salarioTotal: number
  /** Compras + erros + adiantamento */
  descontos: number
  /** O que a ficha diz sobre o vale transporte */
  vtDaFicha?: boolean
}

export function montarFolha(args: {
  mes: string
  /** Quem trabalhou no mês (sem sócios) */
  ativos: Funcionario[]
  registros: RegistroFolha[]
  erros: ErroFuncionario[]
  aquisicoes: Aquisicao[]
  ausencias: Ausencia[]
  pontos: CartaoPontoSalvo[]
  marcas: MarcaBanco[]
  config: ConfigEmpresa
  hoje: string
  /** Documentos guardados: o cartão do VT já enviado conta como "usa", igual na ficha */
  documentos?: DocumentoGuardado[]
}) {
  const { mes, ativos, registros, erros, aquisicoes, ausencias, pontos, marcas, config, hoje, documentos = [] } = args
  const fim = iso(endOfMonth(d(`${mes}-01`)))
  const cartao = new Map(linhasCartao(ativos, ausencias, pontos, config, mes, marcas).map((l) => [l.funcionario.id, l]))
  // desconto de erro ainda não feito aparece só na folha em aberto, e não nos meses já passados
  const mesEmAberto = format(addMonths(d(hoje), -1), 'yyyy-MM')

  const linhas: LinhaFolha[] = [...ativos]
    .sort((a, b) => a.nome.localeCompare(b.nome))
    .map((f) => {
      const r = registros.find((x) => x.id === idRegistroFolha(f.id, mes))
      const c = cartao.get(f.id)
      const parcelas = aquisicoes.filter((a) => a.funcionarioId === f.id).flatMap((a) => a.parcelas)
      // a data da parcela é a do pagamento do salário (começo do mês seguinte): 06/11 é da folha de outubro
      const compras = centavos(parcelas.filter((p) => folhaDaData(p.data) === mes).reduce((s, p) => s + p.valor, 0))
      const comprasAtrasadas = centavos(parcelas.filter((p) => !p.paga && folhaDaData(p.data) < mes).reduce((s, p) => s + p.valor, 0))

      const grupos = gruposDeErros(erros.filter((e) => e.funcionarioId === f.id), hoje)
      const pagos = grupos.filter((g) => g.pago && g.descontadoEm && folhaDaData(g.descontadoEm) === mes)
      const pendentes = mes >= mesEmAberto ? grupos.filter((g) => !g.pago && g.desconto > 0 && g.erros[g.erros.length - 1].data <= fim) : []
      const valorErros = centavos([...pagos, ...pendentes].reduce((s, g) => s + g.desconto, 0))

      const salario = salarioEm(f, fim)
      const vtDaFicha = usaValeTransporte(f, documentos.filter((x) => x.funcionarioId === f.id))
      const alimentacao = c?.alimentacao ?? 0
      const mobilidade = c?.mobilidade ?? 0
      const cultura = c?.cultura ?? 0
      const descontoVA = alimentacao > 0 ? centavos(alimentacao * PERCENTUAL_DESCONTO_VA) : 0
      const comissao = r?.comissao ?? 0
      const adiantamento = r?.adiantamento ?? 0

      return {
        funcionario: f,
        salario,
        compras,
        comprasAtrasadas,
        erros: valorErros,
        errosPendentes: pendentes.length > 0,
        recebeVT: r?.recebeVT ?? vtDaFicha,
        vtDaFicha,
        vtMudadoNoMes: r?.recebeVT !== undefined && r.recebeVT !== vtDaFicha,
        descontoVA,
        adiantamento,
        horas: pontos.find((p) => p.funcionarioId === f.id && p.mes === mes)?.saldoTotal,
        descontarHoras: !!r?.descontarHoras,
        pagarHoras: !!r?.pagarHoras,
        comissao,
        mobilidade,
        cultura,
        alimentacao,
        obs: r?.obs ?? '',
        salarioTotal: centavos(salario + mobilidade + cultura + alimentacao - descontoVA + comissao),
        descontos: centavos(compras + valorErros + adiantamento),
      }
    })

  return { linhas }
}

type Somavel = 'salario' | 'compras' | 'erros' | 'descontoVA' | 'adiantamento' | 'comissao' | 'mobilidade' | 'cultura' | 'alimentacao' | 'salarioTotal' | 'descontos'
export const somaFolha = (linhas: LinhaFolha[], k: Somavel) => centavos(linhas.reduce((s, l) => s + l[k], 0))

const COLUNAS = [
  'COLABORADOR',
  'SALÁRIO BRUTO',
  'DESCONTO COMPRAS',
  'DESCONTO ERROS',
  'VALE TRANSPORTE',
  'DESCONTO VALE ALIMENTAÇÃO',
  'ADIANTAMENTO',
  'HORA FALTA / HORA EXTRA',
  'DESCONTAR / PAGAR HORAS?',
  'COMISSÃO',
  'AUXÍLIO MOBILIDADE',
  'AUXÍLIO CULTURA',
  'VALE ALIMENTAÇÃO',
  'SALÁRIO TOTAL',
  'OBS',
]

/** Linhas da planilha da folha, com título e totais */
export function linhasPlanilhaFolha(linhas: LinhaFolha[], tituloMes: string): (string | number)[][] {
  const s = (k: Somavel) => somaFolha(linhas, k)
  return [
    [`Folha de pagamento - ${tituloMes}`],
    [],
    COLUNAS,
    ...linhas.map((l) => [
      l.funcionario.nome,
      l.salario,
      l.compras,
      l.erros,
      l.recebeVT === undefined ? '' : l.recebeVT ? 'SIM' : 'NÃO',
      l.descontoVA,
      l.adiantamento,
      l.horas === undefined ? '' : textoHoras(l.horas),
      l.horas !== undefined && l.horas < 0 && l.descontarHoras ? 'DESCONTAR' : l.horas !== undefined && l.horas > 0 && l.pagarHoras ? 'PAGAR' : 'NÃO',
      l.comissao,
      l.mobilidade,
      l.cultura,
      l.alimentacao,
      l.salarioTotal,
      l.obs,
    ]),
    ['TOTAL', s('salario'), s('compras'), s('erros'), '', s('descontoVA'), s('adiantamento'), '', '', s('comissao'), s('mobilidade'), s('cultura'), s('alimentacao'), s('salarioTotal'), ''],
  ]
}

export const planilhaFolha = (linhas: LinhaFolha[], tituloMes: string) => xlsx(linhasPlanilhaFolha(linhas, tituloMes), 'Folha')

const reais = (v: number) => `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`

/**
 * E-mail pronto para a contabilidade com o que muda na folha de cada pessoa:
 * vale transporte, descontos (compras, erros, adiantamento), horas que serão descontadas ou pagas, comissão e observação.
 */
export function emailContabilidade(linhas: LinhaFolha[], tituloMes: string) {
  const mes = tituloMes.toLowerCase()
  const blocos: string[] = []
  const semNada: string[] = []
  for (const l of linhas) {
    const itens: string[] = []
    if (l.recebeVT !== undefined) itens.push(`Vale transporte: ${l.recebeVT ? 'SIM' : 'NÃO'}`)
    if (l.compras) itens.push(`Desconto de compras: ${reais(l.compras)}`)
    if (l.erros) itens.push(`Desconto de erros/quebras: ${reais(l.erros)}`)
    if (l.adiantamento) itens.push(`Adiantamento: ${reais(l.adiantamento)}`)
    if (l.descontarHoras && l.horas !== undefined && l.horas < 0) itens.push(`Horas a descontar: ${textoHoras(-l.horas)}`)
    if (l.pagarHoras && l.horas !== undefined && l.horas > 0) itens.push(`Horas extras a pagar: ${textoHoras(l.horas)}`)
    if (l.comissao) itens.push(`Comissão: ${reais(l.comissao)}`)
    if (l.obs) itens.push(`Obs.: ${l.obs}`)
    if (itens.length) blocos.push([l.funcionario.nome.toUpperCase(), ...itens.map((i) => `- ${i}`)].join('\n'))
    else semNada.push(l.funcionario.nome)
  }
  const va = [...new Set(linhas.filter((l) => l.descontoVA).map((l) => l.descontoVA))]
  const corpo = [
    'Olá,',
    '',
    `Seguem as informações para a folha de pagamento de ${mes}:`,
    '',
    ...(blocos.length ? [blocos.join('\n\n'), ''] : ['Nenhum desconto ou alteração neste mês.', '']),
    ...(semNada.length && blocos.length ? [`Sem descontos ou alterações: ${semNada.join(', ')}.`, ''] : []),
    ...(va.length === 1 ? [`Desconto do vale alimentação: ${reais(va[0])} para todas, como de costume.`, ''] : []),
    'Qualquer dúvida, fico à disposição.',
    '',
    'Obrigada!',
  ].join('\n')
  return { assunto: `Folha de pagamento - ${tituloMes}`, corpo }
}
