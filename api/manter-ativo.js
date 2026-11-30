/**
 * Consulta diária para o Supabase não pausar o projeto por falta de uso
 * (no plano grátis, ele pausa depois de cerca de uma semana parado).
 *
 * A Vercel chama este endereço uma vez por dia (veja "crons" no vercel.json).
 * Usa a mesma função da tela de login, procurando um usuário que não existe:
 * passa pelo banco de verdade, mas não lê nem altera dado nenhum.
 */
export async function GET() {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) return Response.json({ ok: false, erro: 'Supabase não configurado na Vercel' }, { status: 500 })

  try {
    const r = await fetch(`${url}/rest/v1/rpc/email_para_login`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: '__manter_ativo__' }),
    })
    if (!r.ok) return Response.json({ ok: false, erro: `Supabase respondeu ${r.status}` }, { status: 502 })
    return Response.json({ ok: true, em: new Date().toISOString() })
  } catch (e) {
    return Response.json({ ok: false, erro: `Supabase fora do ar: ${e instanceof Error ? e.message : e}` }, { status: 503 })
  }
}
