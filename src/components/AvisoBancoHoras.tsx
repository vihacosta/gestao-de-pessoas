import { Clock } from 'lucide-react'
import { Link } from 'react-router-dom'
import { dataBR } from '../lib/clt'
import { avisoBancoHoras } from '../lib/bancoHoras'
import { textoHoras } from '../lib/folha'
import type { CartaoPontoSalvo, Funcionario } from '../lib/types'

/** Aviso de que o banco de horas vai fechar, com quem precisa tirar as horas que sobram */
export function AvisoBancoHoras({ mesFolha, funcionarios, pontos, className }: { mesFolha: string; funcionarios: Funcionario[]; pontos: CartaoPontoSalvo[]; className?: string }) {
  const aviso = avisoBancoHoras(mesFolha, funcionarios, pontos)
  if (!aviso) return null
  const temCartao = pontos.some((p) => p.mes === aviso.mesSaldo)
  return (
    <div className={`rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 ${className ?? ''}`}>
      <div className="flex items-center gap-2 font-semibold">
        <Clock size={18} className="shrink-0" /> O banco de horas fecha em {dataBR(aviso.fimDoBanco)}
      </div>
      {!temCartao ? (
        <p className="mt-1 text-sm">
          Avise as funcionárias que ainda têm horas sobrando para tirarem essas horas antes do fechamento. Importe o cartão ponto do mês para ver quem são.{' '}
          <Link to="/ponto" className="underline">Importar cartão ponto</Link>
        </p>
      ) : aviso.comSaldo.length === 0 ? (
        <p className="mt-1 text-sm">Ninguém tem horas sobrando no cartão ponto. Nada a avisar.</p>
      ) : (
        <>
          <p className="mt-1 text-sm">Avise quem ainda tem horas sobrando que precisa tirar essas horas até lá:</p>
          <ul className="mt-2 flex flex-wrap gap-2 text-sm">
            {aviso.comSaldo.map(({ funcionario, minutos }) => (
              <li key={funcionario.id}>
                <Link to={`/funcionarios/${funcionario.id}`} className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 hover:underline">
                  {funcionario.nome} <span className="font-semibold">{textoHoras(minutos)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
