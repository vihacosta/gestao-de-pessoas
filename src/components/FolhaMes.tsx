import { Copy, Download, Eye, EyeOff, Mail } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth'
import { salvarNoComputador } from '../lib/arquivos'
import type { Aquisicao } from '../lib/aquisicoes'
import { csvCaju, linhasCartao } from '../lib/beneficios'
import { brl } from '../lib/clt'
import type { ErroFuncionario } from '../lib/descontoErros'
import { lerValor } from '../lib/extenso'
import { emailContabilidade, idRegistroFolha, montarFolha, somaFolha, textoHoras, type LinhaFolha, type RegistroFolha } from '../lib/folha'
import { hojeISO } from '../lib/hoje'
import type { Justificativa } from '../lib/justificativas'
import { salvar, useTabela } from '../lib/store'
import type { Ausencia, CartaoPontoSalvo, DocumentoGuardado, Funcionario } from '../lib/types'
import { useConfig } from '../pages/Configuracoes'
import { Botao, Cartao, Entrada, Modal, SimNao, Vazio, cx } from './ui'

const paraTexto = (v?: number) => (v ? v.toFixed(2).replace('.', ',') : '')

/** Valor em reais que grava ao sair do campo */
function CampoValor({ valor, onSalvar, disabled, rotulo }: { valor: number; onSalvar: (v: number | undefined) => void; disabled?: boolean; rotulo: string }) {
  const [texto, setTexto] = useState(paraTexto(valor))
  useEffect(() => setTexto(paraTexto(valor)), [valor])
  function sair() {
    const n = lerValor(texto)
    // texto que não é um valor volta ao que estava, em vez de virar zero
    if (n < 0 || (texto.trim() && !/^[\d.,\s]+$/.test(texto.trim()))) return setTexto(paraTexto(valor))
    if (n !== valor) onSalvar(n || undefined)
  }
  return (
    <div className="ml-auto w-28">
      <Entrada aria-label={rotulo} disabled={disabled} inputMode="decimal" placeholder="0,00" value={texto} onChange={(e) => setTexto(e.target.value)} onBlur={sair} className="px-2 py-1 text-right" />
    </div>
  )
}

function CampoObs({ valor, onSalvar, disabled, rotulo }: { valor: string; onSalvar: (v: string | undefined) => void; disabled?: boolean; rotulo: string }) {
  const [texto, setTexto] = useState(valor)
  useEffect(() => setTexto(valor), [valor])
  return (
    <div className="w-48">
      <Entrada aria-label={rotulo} disabled={disabled} value={texto} onChange={(e) => setTexto(e.target.value)} onBlur={() => texto.trim() !== valor && onSalvar(texto.trim() || undefined)} className="px-2 py-1" />
    </div>
  )
}

/** Folha de pagamento do mês, com as colunas da planilha */
export function FolhaMes({ mes, tituloMes, ativos }: { mes: string; tituloMes: string; ativos: Funcionario[] }) {
  const { podeAlterar } = useAuth()
  const edita = podeAlterar('valores')
  const config = useConfig()
  const { rows: registros, erro } = useTabela<RegistroFolha>('folha')
  const { rows: erros } = useTabela<ErroFuncionario>('erros')
  const { rows: aquisicoes } = useTabela<Aquisicao>('aquisicoes')
  const { rows: ausencias } = useTabela<Ausencia>('ausencias')
  const { rows: pontos } = useTabela<CartaoPontoSalvo>('pontos')
  const { rows: marcas } = useTabela<Justificativa>('justificativas')
  const { rows: documentos } = useTabela<DocumentoGuardado>('documentos')
  const [mostrar, setMostrar] = useState(false)
  const [falha, setFalha] = useState('')
  const [vendoEmail, setVendoEmail] = useState(false)
  const hoje = hojeISO()

  const { linhas } = useMemo(
    () => montarFolha({ mes, ativos, registros, erros, aquisicoes, ausencias, pontos, marcas, config, hoje, documentos }),
    [mes, ativos, registros, erros, aquisicoes, ausencias, pontos, marcas, config, hoje, documentos],
  )
  const podeEditar = edita && !erro
  const cartao = useMemo(() => linhasCartao(ativos, ausencias, pontos, config, mes, marcas), [ativos, ausencias, pontos, config, mes, marcas])
  const semCpf = cartao.filter((l) => !l.cpf)

  async function gravar(acao: () => Promise<void>) {
    setFalha('')
    try {
      await acao()
    } catch (e) {
      setFalha(`Não foi possível salvar: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const atualizar = (f: Funcionario, mudanca: Partial<RegistroFolha>) =>
    gravar(() => {
      const id = idRegistroFolha(f.id, mes)
      const atual = registros.find((r) => r.id === id) ?? { id, mes, funcionarioId: f.id }
      return salvar<RegistroFolha>('folha', { ...atual, ...mudanca })
    })

  const din = (v: number) => (mostrar ? brl(v) : '•••••')
  const cel = (v: number, destaque = false) => <td className={cx('whitespace-nowrap px-2 py-2 text-right', !v && 'text-gray-400', destaque && 'font-semibold')}>{din(v)}</td>
  const total = (k: Parameters<typeof somaFolha>[1]) => <td className="whitespace-nowrap px-2 py-2 text-right">{din(somaFolha(linhas, k))}</td>
  const valorDigitado = (l: LinhaFolha, k: 'comissao' | 'adiantamento', rotulo: string) => (
    <td className="px-2 py-1.5 text-right">
      {mostrar ? <CampoValor rotulo={`${rotulo} de ${l.funcionario.nome}`} valor={l[k]} disabled={!podeEditar} onSalvar={(v) => atualizar(l.funcionario, { [k]: v })} /> : <span className={cx(!l[k] && 'text-gray-400')}>•••••</span>}
    </td>
  )

  return (
    <>
    <Cartao className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-4 py-3">
        <div>
          <h2 className="font-semibold">Folha de pagamento</h2>
          <p className="text-xs text-gray-500">Salário total = bruto + mobilidade + cultura + alimentação − desconto do vale + comissão, como na planilha.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Botao variante="secundario" className="px-3 py-1.5" disabled={!linhas.length} onClick={() => setVendoEmail(true)}>
            <Mail size={15} /> E-mail para a contabilidade
          </Botao>
          <Botao variante="secundario" className="px-3 py-1.5" onClick={() => setMostrar(!mostrar)}>
            {mostrar ? <EyeOff size={15} /> : <Eye size={15} />} {mostrar ? 'Esconder valores' : 'Mostrar valores'}
          </Botao>
          <Botao className="px-3 py-1.5" disabled={!cartao.length} onClick={() => salvarNoComputador(csvCaju(cartao), `CAJU ${mes}.csv`)} title="Planilha do cartão benefício (alimentação, mobilidade e cultura) no padrão do CAJU">
            <Download size={15} /> Baixar para o CAJU
          </Botao>
        </div>
      </div>

      {erro && <p className="bg-amber-50 px-4 py-2 text-sm text-amber-900">A folha ainda não pode ser salva: falta rodar a atualização do banco de dados (supabase/schema.sql).</p>}
      {falha && <p className="bg-red-50 px-4 py-2 text-sm text-red-800">{falha}</p>}

      {linhas.length === 0 ? (
        <Vazio>Nenhum colaborador neste mês.</Vazio>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-right text-xs text-gray-500">
              <tr>
                <th className="sticky left-0 bg-gray-50 px-4 py-2 text-left font-medium">Colaborador</th>
                <th className="px-2 py-2 font-medium">Salário bruto</th>
                <th className="px-2 py-2 font-medium">Compras</th>
                <th className="px-2 py-2 font-medium">Erros</th>
                <th className="px-2 py-2 text-center font-medium">Vale transporte</th>
                <th className="px-2 py-2 font-medium">Desc. vale alim.</th>
                <th className="px-2 py-2 font-medium">Adiantamento</th>
                <th className="px-2 py-2 text-center font-medium">Horas: descontar ou pagar?</th>
                <th className="px-2 py-2 font-medium">Comissão</th>
                <th className="px-2 py-2 font-medium">Mobilidade</th>
                <th className="px-2 py-2 font-medium">Cultura</th>
                <th className="px-2 py-2 font-medium">Vale alim.</th>
                <th className="px-2 py-2 font-medium text-gray-700">Salário total</th>
                <th className="px-2 py-2 text-left font-medium">Obs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {linhas.map((l) => {
                const f = l.funcionario
                return (
                  <tr key={f.id}>
                    <td className="sticky left-0 whitespace-nowrap bg-white px-4 py-2">
                      <Link to={`/funcionarios/${f.id}`} className="font-medium hover:underline">
                        {f.nome}
                      </Link>
                    </td>
                    {cel(l.salario)}
                    <td className={cx('whitespace-nowrap px-2 py-2 text-right', !l.compras && 'text-gray-400')}>
                      {din(l.compras)}
                      {l.comprasAtrasadas > 0 && <span className="block text-xs text-amber-700">+ {din(l.comprasAtrasadas)} atrasado</span>}
                    </td>
                    <td className={cx('whitespace-nowrap px-2 py-2 text-right', !l.erros && 'text-gray-400')}>
                      {din(l.erros)}
                      {l.errosPendentes && <span className="block text-xs text-red-700">a descontar</span>}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-center">
                      <SimNao rotulo={`Vale transporte de ${f.nome}`} valor={l.recebeVT} disabled={!podeEditar} onMudar={(v) => atualizar(f, { recebeVT: v === l.vtDaFicha ? undefined : v })} />
                      {l.recebeVT === undefined ? (
                        <span className="block text-xs text-amber-700">falta na ficha</span>
                      ) : (
                        l.vtMudadoNoMes && <span className="block text-xs text-amber-700" title="Diferente da ficha. Clique no outro botão para voltar.">só neste mês</span>
                      )}
                    </td>
                    {cel(l.descontoVA)}
                    {valorDigitado(l, 'adiantamento', 'Adiantamento')}
                    <td className="whitespace-nowrap px-2 py-1.5 text-center">
                      {l.horas === undefined ? (
                        <span className="text-xs text-gray-400">sem cartão</span>
                      ) : (
                        <>
                          <span className={cx('block text-xs', l.horas < 0 ? 'font-medium text-red-700' : 'text-gray-600')}>{textoHoras(l.horas)}</span>
                          {l.horas < 0 && (
                            <span className="flex items-center justify-center gap-1 text-xs text-gray-500">
                              descontar? <SimNao rotulo={`Descontar horas de ${f.nome}`} valor={l.descontarHoras} disabled={!podeEditar} onMudar={(v) => atualizar(f, { descontarHoras: v })} />
                            </span>
                          )}
                          {l.horas > 0 && (
                            <span className="flex items-center justify-center gap-1 text-xs text-gray-500">
                              pagar? <SimNao rotulo={`Pagar horas de ${f.nome}`} valor={l.pagarHoras} disabled={!podeEditar} onMudar={(v) => atualizar(f, { pagarHoras: v })} />
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    {valorDigitado(l, 'comissao', 'Comissão')}
                    {cel(l.mobilidade)}
                    {cel(l.cultura)}
                    {cel(l.alimentacao)}
                    {cel(l.salarioTotal, true)}
                    <td className="px-2 py-1.5">
                      <CampoObs rotulo={`Observação de ${f.nome}`} valor={l.obs} disabled={!podeEditar} onSalvar={(v) => atualizar(f, { obs: v })} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot className="border-t border-gray-200 bg-gray-50 font-semibold">
              <tr>
                <td className="sticky left-0 bg-gray-50 px-4 py-2">Total</td>
                {total('salario')}
                {total('compras')}
                {total('erros')}
                <td className="whitespace-nowrap px-2 py-2 text-center text-xs font-normal text-gray-600">{linhas.filter((l) => l.recebeVT).length} sim</td>
                {total('descontoVA')}
                {total('adiantamento')}
                <td />
                {total('comissao')}
                {total('mobilidade')}
                {total('cultura')}
                {total('alimentacao')}
                {total('salarioTotal')}
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {semCpf.length > 0 && <p className="px-4 pt-2 text-xs text-amber-700">Sem CPF no cadastro (a planilha do CAJU sai sem o CPF): {semCpf.map((l) => l.funcionario.nome).join(', ')}</p>}
      <p className="px-4 py-2 text-xs text-gray-500">
        Compras, erros, adiantamento, vale transporte (Sim/Não) e horas ficam à parte e não mudam o salário total, igual à planilha. Para ver Adiantamento e Comissão como campos, clique em Mostrar valores.
      </p>
    </Cartao>
    {vendoEmail && <EmailContabilidade {...emailContabilidade(linhas, tituloMes)} onFechar={() => setVendoEmail(false)} />}
    </>
  )
}

/** Mostra o e-mail pronto para copiar ou abrir no programa de e-mail */
function EmailContabilidade({ assunto, corpo, onFechar }: { assunto: string; corpo: string; onFechar: () => void }) {
  const [copiado, setCopiado] = useState('')
  function copiar(texto: string, qual: string) {
    navigator.clipboard.writeText(texto)
    setCopiado(qual)
    setTimeout(() => setCopiado(''), 2000)
  }
  return (
    <Modal titulo="E-mail para a contabilidade" aberto onFechar={onFechar} largura="max-w-2xl">
      <div className="space-y-3 p-5 text-sm">
        <div className="flex items-center gap-2">
          <span className="text-gray-500">Assunto:</span>
          <span className="mr-auto font-medium">{assunto}</span>
          <Botao variante="fantasma" className="px-2 py-1" onClick={() => copiar(assunto, 'assunto')}>
            <Copy size={14} /> {copiado === 'assunto' ? 'Copiado!' : 'Copiar'}
          </Botao>
        </div>
        <textarea readOnly value={corpo} rows={16} className="w-full rounded-lg border border-gray-300 bg-gray-50 p-3 font-mono text-xs" aria-label="Texto do e-mail" />
        <p className="text-xs text-gray-500">Confira os valores antes de enviar. Lembre de anexar o pacote baixado na folha de pagamento.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Botao variante="secundario" onClick={() => (window.location.href = `mailto:?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`)}>
            <Mail size={15} /> Abrir no e-mail
          </Botao>
          <Botao onClick={() => copiar(corpo, 'corpo')}>
            <Copy size={15} /> {copiado === 'corpo' ? 'Copiado!' : 'Copiar texto'}
          </Botao>
        </div>
      </div>
    </Modal>
  )
}
