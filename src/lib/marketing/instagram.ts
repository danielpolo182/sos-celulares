// Chamadas à API da Meta para publicar stories na conta do Instagram da loja.
// Documentação consultada em 26/11/2026 (API v27.0, "API do Instagram com Login Unificado"):
//   https://developers.facebook.com/docs/instagram-platform/content-publishing
//   https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started
// O token é de usuário do sistema, as chamadas vão para graph.facebook.com e a conta se descobre em
// /me/assigned_instagram_accounts (/me NÃO é a conta). Versões mudam: reler antes de mexer.
//
// O token vai só no cabeçalho. Nenhuma mensagem de erro deste módulo o contém.
// Módulo sem dependências do projeto, para os roteiros de conferência o carregarem direto.

const BASE = 'https://graph.facebook.com/v27.0'

export type EstadoConteiner = 'FINISHED' | 'IN_PROGRESS' | 'ERROR' | 'EXPIRED' | 'PUBLISHED'

export class ErroMeta extends Error {
  status: number
  /** Código de erro da Meta (190 = token inválido ou revogado); null quando a resposta não trouxe. */
  codigo: number | null
  constructor(mensagem: string, status: number, codigo: number | null) {
    super(mensagem)
    this.name = 'ErroMeta'
    this.status = status
    this.codigo = codigo
  }
}

/** Identificadores da Meta são numéricos. Qualquer outra coisa não entra no endereço da chamada. */
function soDigitos(id: string): string {
  if (!/^\d+$/.test(id)) throw new ErroMeta('identificador inválido', 0, null)
  return id
}

async function chamar(metodo: 'GET' | 'POST', caminho: string, token: string, dados?: Record<string, unknown>): Promise<Record<string, unknown>> {
  let url = `${BASE}/${caminho}`
  let body: string | undefined
  if (metodo === 'GET' && dados) url += '?' + new URLSearchParams(dados as Record<string, string>).toString()
  else if (dados) body = JSON.stringify(dados)
  let resposta: Response
  try {
    resposta = await fetch(url, {
      method: metodo, body, cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    })
  } catch {
    throw new ErroMeta('sem resposta da Meta', 0, null)
  }
  const json = await resposta.json().catch(() => ({})) as Record<string, unknown>
  if (!resposta.ok) {
    const erro = (json.error ?? {}) as { message?: unknown; code?: unknown }
    const texto = String(erro.message ?? `HTTP ${resposta.status}`).split(token).join('[token]')
    throw new ErroMeta(texto, resposta.status, typeof erro.code === 'number' ? erro.code : null)
  }
  return json
}

/** A conta profissional do Instagram que o token alcança. Erro se não for exatamente uma. */
export async function contaInstagram(token: string): Promise<{ id: string; username: string }> {
  const r = await chamar('GET', 'me/assigned_instagram_accounts', token, { fields: 'id,username' })
  const contas = (Array.isArray(r.data) ? r.data : []) as { id: string; username: string }[]
  if (contas.length !== 1) throw new ErroMeta(`o token alcança ${contas.length} conta(s) do Instagram; esperava exatamente uma`, 200, null)
  return { id: String(contas[0].id), username: String(contas[0].username ?? '') }
}

/** Cria o contêiner de um story de vídeo. A Meta baixa o arquivo de `videoUrl`. */
export async function criarConteinerStory(igId: string, videoUrl: string, token: string): Promise<string> {
  const r = await chamar('POST', `${soDigitos(igId)}/media`, token, { media_type: 'STORIES', video_url: videoUrl })
  return String(r.id)
}

export async function estadoDoConteiner(conteinerId: string, token: string): Promise<EstadoConteiner> {
  const r = await chamar('GET', soDigitos(conteinerId), token, { fields: 'status_code' })
  return String(r.status_code) as EstadoConteiner
}

/** Publica o contêiner pronto e devolve o id da mídia. */
export async function publicarConteiner(igId: string, conteinerId: string, token: string): Promise<string> {
  const r = await chamar('POST', `${soDigitos(igId)}/media_publish`, token, { creation_id: soDigitos(conteinerId) })
  return String(r.id)
}

/** Link público da mídia; null se a Meta não der (não é motivo para falhar a publicação). */
export async function linkDaMidia(midiaId: string, token: string): Promise<string | null> {
  try {
    const r = await chamar('GET', soDigitos(midiaId), token, { fields: 'permalink' })
    return typeof r.permalink === 'string' ? r.permalink : null
  } catch {
    return null
  }
}

// ---------- métricas (só leitura; pedem a permissão instagram_manage_insights) ----------
// Formatos conferidos lendo a conta em 02/12/2026. Devolvem a resposta crua: quem interpreta é metricas.ts.

type MidiaListada = { id: string; produto: 'STORY' | 'REELS' | 'FEED'; tipo: string; publicadoEm: string; link: string | null }
const CAMPOS_DA_MIDIA = 'id,media_type,media_product_type,timestamp,permalink'

function midiasDaResposta(r: Record<string, unknown>, story: boolean): MidiaListada[] {
  const linhas = (Array.isArray(r.data) ? r.data : []) as Record<string, unknown>[]
  return linhas.filter((m) => m.id && m.timestamp).map((m) => ({
    id: String(m.id),
    produto: story ? 'STORY' : m.media_product_type === 'REELS' ? 'REELS' : 'FEED',
    tipo: String(m.media_type ?? ''),
    publicadoEm: String(m.timestamp),
    link: typeof m.permalink === 'string' ? m.permalink : null,
  }))
}

/** Seguidores, seguindo e número de publicações da conta, agora. */
export async function resumoDaConta(igId: string, token: string): Promise<{ seguidores: number; seguindo: number; publicacoes: number }> {
  const r = await chamar('GET', soDigitos(igId), token, { fields: 'followers_count,follows_count,media_count' })
  return { seguidores: Number(r.followers_count ?? 0), seguindo: Number(r.follows_count ?? 0), publicacoes: Number(r.media_count ?? 0) }
}

/** Os stories que estão no ar (a Meta só lista os das últimas 24 h). */
export async function storiesNoAr(igId: string, token: string): Promise<MidiaListada[]> {
  return midiasDaResposta(await chamar('GET', `${soDigitos(igId)}/stories`, token, { fields: CAMPOS_DA_MIDIA, limit: '100' }), true)
}

/** As últimas publicações do feed (posts, carrosséis e Reels). */
export async function midiasRecentes(igId: string, max: number, token: string): Promise<MidiaListada[]> {
  return midiasDaResposta(await chamar('GET', `${soDigitos(igId)}/media`, token, { fields: CAMPOS_DA_MIDIA, limit: String(max) }), false)
}

export function metricasDaMidia(midiaId: string, metricas: string[], token: string) {
  return chamar('GET', `${soDigitos(midiaId)}/insights`, token, { metric: metricas.join(',') })
}

/** Navegação do story dividida em avançou, voltou, saiu e pulou para o próximo perfil. */
export function navegacaoDoStory(midiaId: string, token: string) {
  return chamar('GET', `${soDigitos(midiaId)}/insights`, token, { metric: 'navigation', breakdown: 'story_navigation_action_type' })
}

/** Totais da conta entre `desde` e `ate` (segundos). Com `por`, vêm divididos (media_product_type, follow_type). */
export function totaisDaConta(igId: string, desde: number, ate: number, metricas: string[], token: string, por?: string) {
  return chamar('GET', `${soDigitos(igId)}/insights`, token, {
    metric: metricas.join(','), period: 'day', metric_type: 'total_value', since: String(desde), until: String(ate), ...(por ? { breakdown: por } : {}),
  })
}

/** Novos seguidores no período (a Meta só guarda os últimos 30 dias e não dá o dia corrente). */
export function novosSeguidores(igId: string, desde: number, ate: number, token: string) {
  return chamar('GET', `${soDigitos(igId)}/insights`, token, { metric: 'follower_count', period: 'day', since: String(desde), until: String(ate) })
}

/** Seguidores por cidade, agora (a Meta entrega as cidades com mais seguidores). */
export function cidadesDosSeguidores(igId: string, token: string) {
  return chamar('GET', `${soDigitos(igId)}/insights`, token, {
    metric: 'follower_demographics', period: 'lifetime', metric_type: 'total_value', breakdown: 'city',
  })
}

/** Texto para mostrar ao Daniel quando a publicação falha. */
export function mensagemParaTela(e: unknown): string {
  if (e instanceof ErroMeta) {
    if (e.codigo === 190 || e.status === 401 || e.status === 403) return 'O Instagram recusou o acesso. O token precisa ser trocado.'
    return ('O Instagram recusou: ' + e.message).slice(0, 220)
  }
  return 'Erro inesperado ao publicar.'
}
