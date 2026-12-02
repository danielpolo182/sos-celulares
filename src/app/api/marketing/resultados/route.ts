// src/app/api/marketing/resultados/route.ts
// Aba Resultados da página /aprovacoes: junta o que a coleta gravou (marketing_metricas, marketing_conta_dia),
// as contagens do OctaOS (ordens de serviço e contatos novos do WhatsApp: só quem escreveu primeiro) e duas leituras ao vivo da Meta
// (contas únicas alcançadas por semana e cidades dos seguidores). Só números; nenhum dado de cliente sai daqui.
// Só responde para usuário logado cuja loja tem a fila ligada. Tudo é lido com a sessão: a política de loja
// decide o que ela enxerga. O token do Instagram fica no servidor.
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { HORARIOS_PADRAO } from '@/lib/marketing/grade'
import { totaisDaConta, cidadesDosSeguidores } from '@/lib/marketing/instagram'
import { lerMetricas, lerDivisao } from '@/lib/marketing/metricas'
import { contatosNovos, janelas, montarResultados, SEMANAS, type ConversaCriada, type DiaDaConta, type MidiaMedida } from '@/lib/marketing/resultados'
import { lerConfigBot } from '@/lib/whatsapp/botRegras'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const ESPERA_META_MS = 6_000      // a tela não fica presa se a Meta demorar: cai para o que está gravado
const DIAS_DE_MIDIA = 60
const TETO_DE_CONVERSAS = 1000    // o banco devolve no máximo isto por leitura: chegando aqui, o número não é confiável

/** Devolve null em vez de falhar ou de esperar demais. */
async function semTravar<T>(promessa: Promise<T>): Promise<T | null> {
  const limite = new Promise<null>((ok) => setTimeout(() => ok(null), ESPERA_META_MS))
  return Promise.race([promessa.catch(() => null), limite])
}

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Faça login no OctaOS.' }, { status: 401 })
  // A política de loja filtra: só vem a linha da loja do usuário. Tabela inexistente também cai aqui.
  const { data: config, error } = await supabase.from('marketing_config').select('horarios, ig_user_id, metricas_em').limit(1).maybeSingle()
  if (error || !config) return NextResponse.json({ error: 'A fila não está ligada para esta loja.' }, { status: 404 })
  const horarios = Array.isArray(config.horarios) && config.horarios.length ? config.horarios as string[] : HORARIOS_PADRAO

  const agora = new Date()
  const js = janelas(agora, SEMANAS)
  const iso = (segundos: number) => new Date(segundos * 1000).toISOString()
  const contarOS = async (k: number): Promise<number | null> => {
    const { count, error: erro } = await supabase.from('ordens_servico').select('id', { count: 'exact', head: true })
      .gte('created_at', iso(js[k].desde)).lte('created_at', iso(js[k].ate)).is('deleted_at', null)
    return erro ? null : count ?? 0
  }
  // Contato novo é a conversa que a pessoa abriu. Aviso de OS, consulta do agente e mensagem enviada pelo celular
  // também criam conversa, então cada uma vem com a sua mensagem mais antiga e a regra (contatosNovos) decide.
  const contarContatos = async (): Promise<(number | null)[]> => {
    const [conversas, wa] = await Promise.all([
      supabase.from('wa_conversas').select('telefone, criado_em, wa_mensagens(direcao, criado_em)')
        .gte('criado_em', iso(js[SEMANAS - 1].desde))
        .order('criado_em', { ascending: false })
        .order('criado_em', { referencedTable: 'wa_mensagens', ascending: true })
        .limit(1, { referencedTable: 'wa_mensagens' })
        .limit(TETO_DE_CONVERSAS),
      supabase.from('wa_config').select('bot_config').limit(1).maybeSingle(),
    ])
    if (conversas.error || !conversas.data || conversas.data.length >= TETO_DE_CONVERSAS) return js.map(() => null)
    const linhas = conversas.data as unknown as { telefone: string | null; criado_em: string; wa_mensagens: { direcao: string }[] | null }[]
    const lista: ConversaCriada[] = linhas.map((c) => ({ telefone: c.telefone, criadoEm: c.criado_em, primeira: c.wa_mensagens?.[0]?.direcao ?? null }))
    return contatosNovos(lista, js, [lerConfigBot(wa.data?.bot_config).dono_telefone])
  }

  const token = process.env.INSTAGRAM_TOKEN
  const igId = typeof config.ig_user_id === 'string' ? config.ig_user_id : null
  const agoraS = Math.floor(agora.getTime() / 1000)
  // Contas únicas alcançadas na janela inteira (somar os dias contaria a mesma pessoa várias vezes)
  const alcanceDaJanela = async (k: number) => {
    if (!token || !igId) return null
    const r = await semTravar(totaisDaConta(igId, js[k].desde, Math.min(js[k].ate, agoraS), ['reach'], token, 'follow_type'))
    const total = r ? lerMetricas(r).reach : undefined
    if (typeof total !== 'number') return null
    const fatias = lerDivisao(r!).reach ?? {}
    return { total, naoSeguidores: typeof fatias.NON_FOLLOWER === 'number' ? fatias.NON_FOLLOWER : Object.keys(fatias).length ? 0 : null }
  }

  const [dias, midias, primeiraConversa, os, contatos, alcance, cidadesCruas] = await Promise.all([
    supabase.from('marketing_conta_dia').select('dia, seguidores, numeros').gte('dia', js[SEMANAS - 1].inicio).order('dia', { ascending: false }),
    supabase.from('marketing_metricas').select('ig_media_id, produto, publicado_em, link, fila_id, titulo, dados, numeros, poucos_espectadores')
      .gte('publicado_em', new Date(agora.getTime() - DIAS_DE_MIDIA * 86_400_000).toISOString()).order('publicado_em', { ascending: false }).limit(400),
    supabase.from('wa_conversas').select('criado_em').order('criado_em', { ascending: true }).limit(1).maybeSingle(),
    Promise.all(js.map((_, k) => contarOS(k))),
    contarContatos(),
    Promise.all(js.map((_, k) => alcanceDaJanela(k))),
    token && igId ? semTravar(cidadesDosSeguidores(igId, token)) : null,
  ])
  if (dias.error || midias.error) return NextResponse.json({ error: 'Não consegui ler os resultados.' }, { status: 500 })

  // O WhatsApp só é registrado no OctaOS a partir de certa data: janela que começa antes disso não entra na média
  const comecoDoRegistro = primeiraConversa.data?.criado_em ? Date.parse(primeiraConversa.data.criado_em as string) / 1000 : null
  const contatosValidos = contatos.map((n, k) => (comecoDoRegistro !== null && js[k].desde >= comecoDoRegistro ? n : k === 0 ? n : null))

  const resultados = montarResultados({
    agora, horarios,
    dias: (dias.data ?? []) as DiaDaConta[],
    midias: (midias.data ?? []) as MidiaMedida[],
    os, contatos: contatosValidos, alcance,
    cidades: cidadesCruas ? lerDivisao(cidadesCruas).follower_demographics ?? null : null,
    coletadoEm: (config.metricas_em as string | null) ?? null,
  })
  return NextResponse.json(resultados)
}
