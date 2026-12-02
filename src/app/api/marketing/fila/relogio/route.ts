// src/app/api/marketing/fila/relogio/route.ts
// Relógio da fila de aprovação: publica no Instagram o que foi aprovado e já está na hora,
// uma vez por hora guarda as métricas do Instagram (metricas.ts) e, quando a loja liga esse aviso,
// marca como pronta e avisa pelo WhatsApp a OS cujo story entrou na fila (avisoDoStory.ts).
// Chamado a cada 5 minutos pelo pg_cron do Supabase, sem sessão; exige o FILA_RELOGIO_SECRET (ou o CRON_SECRET).
// Chamar à toa não faz nada, e duas chamadas ao mesmo tempo não publicam em dobro (ver publicar.ts).
import { NextRequest, NextResponse } from 'next/server'
import { clienteDeServico } from '@/lib/whatsapp/notify'
import { tocarRelogio } from '@/lib/marketing/publicar'
import { depsReais } from '@/lib/marketing/publicar-deps'
import { coletar } from '@/lib/marketing/metricas'
import { depsDeMetricas } from '@/lib/marketing/metricas-deps'
import { avisarStoriesProntos } from '@/lib/whatsapp/avisoDoStory'
import { depsDoAvisoDoStory } from '@/lib/whatsapp/avisoDoStoryDeps'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Para de começar itens novos aqui, para a rota terminar dentro do limite de 60 s
const TEMPO_MAXIMO_MS = 45_000
// A coleta de métricas só começa se a publicação terminou cedo, e para antes do limite da rota
const COMECAR_METRICAS_ATE_MS = 25_000
const LIMITE_DA_ROTA_MS = 52_000

export async function GET(request: NextRequest) {
  // Aceita o segredo próprio do relógio (FILA_RELOGIO_SECRET) ou o CRON_SECRET das rotinas da Vercel.
  // O próprio existe porque o CRON_SECRET está marcado como sensível na Vercel e não pode ser lido
  // para ser colado na tarefa do pg_cron.
  const segredos = [process.env.FILA_RELOGIO_SECRET, process.env.CRON_SECRET].filter((s): s is string => !!s)
  const recebido = request.headers.get('authorization')
  if (!segredos.some(s => recebido === `Bearer ${s}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const inicio = Date.now()
  const supabase = clienteDeServico()
  // Aviso de pronta pelo story: não depende do Instagram e corre junto com a publicação (poucos envios por toque).
  // Erro aqui fica no log e não muda a resposta do relógio.
  const avisos = avisarStoriesProntos(depsDoAvisoDoStory(supabase), new Date())
    .then((r) => { if (r.avisados || r.semEnvio) console.log('[fila] avisos de pronta', JSON.stringify(r)); return r })
    .catch((e) => { console.error('[fila] avisos de pronta falharam:', e instanceof Error ? e.message : e); return null })

  // Sem token não toca em nenhum item: eles continuam aprovados e saem quando o token for cadastrado
  const token = process.env.INSTAGRAM_TOKEN
  if (!token) { await avisos; return NextResponse.json({ ok: false, erro: 'INSTAGRAM_TOKEN não configurado' }) }

  let resumo: Awaited<ReturnType<typeof tocarRelogio>>
  try {
    resumo = await tocarRelogio(depsReais(supabase, token), TEMPO_MAXIMO_MS)
    console.log('[fila] relógio', JSON.stringify(resumo))
  } catch (e) {
    console.error('[fila] relógio falhou:', e instanceof Error ? e.message : e)
    await avisos
    return NextResponse.json({ ok: false, erro: 'Não consegui consultar a fila.' }, { status: 500 })
  }

  // Métricas do Instagram, uma vez por hora, só com tempo de sobra e sempre depois de publicar.
  // Erro aqui (tabela ainda não criada, Meta fora do ar) fica no log e não muda a resposta do relógio.
  let metricas: Awaited<ReturnType<typeof coletar>> | null = null
  if (Date.now() - inicio <= COMECAR_METRICAS_ATE_MS) {
    try {
      metricas = await coletar(depsDeMetricas(supabase, token), LIMITE_DA_ROTA_MS - (Date.now() - inicio))
      if (metricas.lojas) console.log('[fila] métricas', JSON.stringify(metricas))
    } catch (e) {
      console.error('[fila] métricas falharam:', e instanceof Error ? e.message : e)
    }
  }
  const avisosDePronta = await avisos
  return NextResponse.json({ ok: true, ...resumo, ...(metricas?.lojas ? { metricas } : {}), ...(avisosDePronta?.avisados || avisosDePronta?.semEnvio ? { avisosDePronta } : {}) })
}
