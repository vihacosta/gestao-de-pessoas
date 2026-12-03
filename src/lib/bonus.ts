/**
 * Bônus por assiduidade mensal (termo nº 9 da empresa, regra de novembro/2026).
 *
 * Perde o bônus do mês quem:
 * 1. está em período de experiência (o bônus começa no mês seguinte ao fim da experiência);
 * 2. ficou devendo `bonusLimiteDia` horas ou mais num único dia, mesmo compensando depois;
 * 3. somou no mês `bonusLimiteMes` horas ou mais de ausências e atrasos não compensados
 *    (inclusive atrasos dentro da tolerância, que também entram na folha).
 *
 * Faltas justificadas, atestados e licenças (maternidade/paternidade) fazem perder.
 * Não contam: falecimento, casamento, férias, folga e dispensa.
 * Horas extras do mês, inclusive do próprio dia, entram no saldo do banco até serem usadas.
 *
 * Banco de horas (decidido em 30/11/2026): quando o banco é usado (horas do banco no lançamento manual ou dia
 * marcado como "Usou banco de horas" no cartão), o saldo que já existia abate a ausência e só o que ele não
 * cobriu conta nas regras 2 e 3. Ex.: falta de 5h com 2h no banco deixa 3h devidas: não perde pela regra do dia.
 * Com o cartão, o saldo é estimado, então aparece um aviso para conferir. Lançamento manual marcado como uso do
 * banco, sem cartão, vale como cobertura total (não há saldo para comparar). Dia sem marcação no cartão só é
 * salvo pelo banco se o saldo cobrir a ausência inteira.
 */
import { addDays, differenceInCalendarDays, endOfMonth, format, getDay, isAfter, isBefore, max as maxDate, min as minDate } from 'date-fns'
import { d, iso } from './clt'
import { minutosAbonados, tiposNaFolha, type Justificativa } from './justificativas'
import type { Ausencia, CartaoPontoSalvo, ConfigEmpresa, Funcionario, TipoAusencia } from './types'

export type MarcaBanco = Pick<Justificativa, 'funcionarioId' | 'data' | 'usoBanco'>

/** Jornada diária média (44h semanais em 5 dias) */
export const JORNADA_DIA = 8.8

/** Não fazem perder o bônus (decidido em 30/11/2026: casamento também é liberado; licenças fazem perder) */
export const tiposIgnoradosNoBonus: TipoAusencia[] = ['falecimento', 'casamento']

export type StatusBonus = 'recebe' | 'perde' | 'experiencia' | 'fora'

export interface ResultadoBonus {
  status: StatusBonus
  valor: number
  motivos: string[]
  /** Pontos para conferir (não mudam o resultado) */
  avisos: string[]
  /** Calculado a partir do cartão ponto importado */
  usouCartao: boolean
  /** Horas de ausência/atraso não compensadas no mês */
  horasNaoCompensadas: number
  ocorrencias: Ausencia[]
}

export const fimExperiencia = (f: Funcionario, c: ConfigEmpresa) => iso(addDays(d(f.dataAdmissao), c.diasExperiencia - 1))

const fmtH = (h: number) => {
  const horas = Math.floor(h + 1e-9)
  const min = Math.round((h - horas) * 60)
  return min ? `${horas}h${String(min).padStart(2, '0')}` : `${horas}h`
}

/** Dias úteis (seg a sex) da ausência dentro do mês */
function diasNoMes(a: Ausencia, ini: Date, fim: Date): string[] {
  const dias: string[] = []
  const de = maxDate([d(a.inicio), ini])
  const ate = minDate([d(a.fim), fim])
  for (let x = de; !isAfter(x, ate); x = addDays(x, 1)) {
    const dow = getDay(x)
    if (a.inicio === a.fim || (dow !== 0 && dow !== 6)) dias.push(iso(x))
  }
  return dias
}

/** @param mes yyyy-MM */
export function bonusDoMes(f: Funcionario, ausencias: Ausencia[], mes: string, c: ConfigEmpresa, cartao?: CartaoPontoSalvo, marcas: MarcaBanco[] = []): ResultadoBonus {
  const diasBanco = new Set(marcas.filter((j) => j.usoBanco && j.funcionarioId === f.id).map((j) => j.data))
  const ini = d(`${mes}-01`)
  const fim = endOfMonth(ini)
  const vazio = { valor: 0, motivos: [] as string[], avisos: [] as string[], usouCartao: !!cartao, horasNaoCompensadas: 0, ocorrencias: [] as Ausencia[] }
  if (f.tipo === 'socio') return { ...vazio, status: 'fora' }

  if (isAfter(d(f.dataAdmissao), fim) || (f.dataDemissao && isBefore(d(f.dataDemissao), ini)))
    return { ...vazio, status: 'fora' }

  // experiência: elegível só a partir do mês seguinte ao fim da experiência
  const fimExp = d(fimExperiencia(f, c))
  if (!isAfter(ini, endOfMonth(fimExp)))
    return { ...vazio, status: 'experiencia', motivos: [`Em experiência até ${format(fimExp, 'dd/MM/yyyy')}`] }

  const todasDoMes = ausencias
    .filter((a) => a.funcionarioId === f.id)
    .filter((a) => !isAfter(d(a.inicio), fim) && !isBefore(d(a.fim), ini))
    .sort((a, b) => a.inicio.localeCompare(b.inicio))
  let doMes = todasDoMes.filter((a) => !tiposIgnoradosNoBonus.includes(a.tipo))

  const motivos: string[] = []
  const avisos: string[] = []
  let naoCompensadas = 0

  if (cartao) {
    // Dias de falecimento (nojo) e casamento registrados à mão não contam
    const diasIgnorados = new Set(todasDoMes.filter((a) => tiposIgnoradosNoBonus.includes(a.tipo)).flatMap((a) => diasNoMes(a, ini, fim)))
    const r = analisarCartao(cartao, c, diasIgnorados, diasBanco)
    motivos.push(...r.motivos)
    avisos.push(...r.avisos)
    naoCompensadas += r.naoCompensadas / 60
    // Do registro manual, só entra o que o cartão não mostra como falta (atestados, licenças, faltas abonadas)
    const diasComRotulo = new Set(cartao.dias.filter((x) => x.rotulo).map((x) => x.data))
    doMes = doMes.filter((a) => tiposSoManuais.includes(a.tipo) && !diasNoMes(a, ini, fim).every((x) => diasComRotulo.has(x)))
  }

  for (const a of doMes) {
    // Só faltas e horas devidas podem ser marcadas como uso do banco
    const dias = diasNoMes(a, ini, fim).filter((x) => !(tiposNaFolha[a.tipo] && diasBanco.has(x)))
    if (!dias.length) continue
    const umDia = a.inicio === a.fim
    const horasDia = umDia && a.horas != null ? a.horas : JORNADA_DIA
    const totalHoras = horasDia * dias.length
    // o banco de horas nunca cobre atestado (vale também para registros antigos)
    const banco = a.tipo === 'atestado' ? 0 : Math.min(a.horasBanco ?? 0, totalHoras)
    const compensadas = a.horasCompensadas ?? 0
    const devidasNoDia = horasDia - banco / dias.length

    // Regra do dia: ficou devendo 4h ou mais num dia (o que o banco não cobriu), perde mesmo compensando depois
    if (devidasNoDia >= c.bonusLimiteDia - 1e-9) {
      const quando = dias.length > 1 ? `${format(d(dias[0]), 'dd/MM')} a ${format(d(dias[dias.length - 1]), 'dd/MM')}` : format(d(dias[0]), 'dd/MM')
      const cobriu = banco > 0 ? ` (o banco cobriu ${fmtH(banco)})` : ''
      motivos.push(`Ausência de ${umDia && a.horas != null ? fmtH(horasDia) : dias.length > 1 ? `${dias.length} dias` : 'dia inteiro'} em ${quando}${cobriu}`)
    }
    naoCompensadas += Math.max(0, totalHoras - banco - compensadas)
  }

  if (c.bonusLimiteMes != null && naoCompensadas >= c.bonusLimiteMes - 1e-9)
    motivos.push(`${fmtH(naoCompensadas)} de ausências/atrasos não compensados no mês (limite ${fmtH(c.bonusLimiteMes)})`)

  return {
    status: motivos.length ? 'perde' : 'recebe',
    valor: motivos.length ? 0 : c.valorBonus,
    motivos,
    avisos,
    horasNaoCompensadas: naoCompensadas,
    ocorrencias: doMes,
    usouCartao: !!cartao,
  }
}

/** Tipos de ocorrência que o cartão ponto não mostra na coluna de faltas (dias abonados) */
export const tiposSoManuais: TipoAusencia[] = ['atestado', 'falta_justificada', 'licenca_maternidade', 'licenca_paternidade', 'casamento', 'outro']

/** Rótulos do cartão que não contam como ausência para o bônus */
const rotulosNeutros = ['Férias', 'Folga', 'Dispensa']
const rotulosLicenca = ['Licença-maternidade', 'Licença-paternidade']

/**
 * Aplica as regras do bônus a um cartão ponto (valores em minutos).
 * - Regra do dia: ausência >= limite num dia perde, a menos que o saldo do banco ANTES daquele dia cubra tudo.
 *   Em dia marcado como uso do banco, só perde se o que o saldo não cobriu chegar ao limite.
 *   O saldo do dia é estimado: saldo anterior + extras - faltas dos dias anteriores do mês.
 * - Regra do mês: faltas - extras do mês - saldo anterior positivo >= limite perde. Atestados não são cobertos pelo banco.
 */
export function analisarCartao(cartao: CartaoPontoSalvo, c: ConfigEmpresa, diasIgnorados = new Set<string>(), diasBanco = new Set<string>()) {
  const motivos: string[] = []
  const avisos: string[] = []
  const limiteDia = c.bonusLimiteDia * 60
  let banco = Math.max(0, cartao.saldoAnterior)
  let faltasComuns = 0
  let atestados = 0
  let extras = 0

  for (const dia of [...cartao.dias].sort((a, b) => a.data.localeCompare(b.data))) {
    const quando = format(d(dia.data), 'dd/MM')
    let aus = 0
    let atestado = false
    if (diasIgnorados.has(dia.data) || (dia.rotulo && rotulosNeutros.includes(dia.rotulo))) aus = 0
    else if (dia.rotulo && rotulosLicenca.includes(dia.rotulo)) {
      // licença faz perder o bônus do mês (decidido em 30/11/2026)
      if (!motivos.some((m) => m.startsWith(dia.rotulo!))) motivos.push(`${dia.rotulo} no mês`)
    } else if (dia.rotulo === 'Atestado') {
      aus = Math.max(dia.faltas, dia.cargaHoraria - dia.trabalhado, 0)
      atestado = true
    } else aus = dia.faltas

    // horas abonadas não aparecem como falta no cartão: avisa para conferir se foi atestado
    const abonado = diasIgnorados.has(dia.data) ? 0 : minutosAbonados(dia)
    if (abonado > 0) avisos.push(`${fmtH(abonado / 60)} abonadas em ${quando}: se foi atestado, conta como ausência para o bônus. Confira`)

    if (aus > 0 && !atestado && diasBanco.has(dia.data)) {
      const disponivel = Math.max(0, banco) + dia.extras
      const descoberto = Math.max(0, aus - disponivel)
      if (descoberto > 0)
        avisos.push(`Uso do banco marcado em ${quando}: o saldo estimado (${fmtH(disponivel / 60)}) não cobre a ausência de ${fmtH(aus / 60)}, ficaram ${fmtH(descoberto / 60)} devidas. Confira no cartão`)
      if (descoberto >= limiteDia) motivos.push(`Ausência de ${fmtH(aus / 60)} em ${quando}: o banco cobriu ${fmtH(disponivel / 60)} e ficaram ${fmtH(descoberto / 60)} devidas`)
      faltasComuns += aus
      extras += dia.extras
      banco += dia.extras - aus + descoberto // o saldo zera; o que faltou entra na soma do mês
      continue
    }

    if (aus > 0 && aus >= limiteDia) {
      if (!atestado && banco >= aus) avisos.push(`Ausência de ${fmtH(aus / 60)} em ${quando} coberta pelo banco de horas (saldo estimado de ${fmtH(banco / 60)} no dia): confira no cartão`)
      else motivos.push(`${atestado ? 'Atestado' : dia.rotulo === 'Falta' ? 'Falta' : 'Ausência'} de ${fmtH(aus / 60)} em ${quando}`)
    }
    if (atestado) atestados += aus
    else faltasComuns += aus
    extras += dia.extras
    banco += dia.extras - (atestado ? 0 : aus)
  }

  const naoCompensadas = Math.max(0, faltasComuns - extras - Math.max(0, cartao.saldoAnterior)) + atestados
  return { motivos, avisos, naoCompensadas, faltas: faltasComuns + atestados, extras }
}

export const horasTexto = fmtH
export const diasEntre = (a: Ausencia) => differenceInCalendarDays(d(a.fim), d(a.inicio)) + 1
