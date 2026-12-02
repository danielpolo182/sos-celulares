// src/lib/marketing/metricas.ts
// Coleta das métricas do Instagram: de hora em hora guarda os números de cada story (que a Meta só
// entrega nas 24 h em que ele está no ar), dos Reels e posts recentes e da conta, dia a dia.
// Só leitura na Meta. Roda dentro do relógio da fila, DEPOIS de publicar, e nenhum erro daqui atrapalha a publicação.
// Formatos e nomes das métricas conferidos lendo a conta em 02/12/2026 (API v27.0).
// Módulo sem dependências do projeto: conferir-metricas.mjs o carrega direto.

export const INTERVALO_COLETA_MIN = 55     // o relógio toca a cada 5 min; isto dá uma coleta por hora
export const DIAS_PARA_TRAS = 35           // até onde a coleta volta para preencher dias que faltam (5 janelas de 7 dias da aba Resultados)
export const DIAS_NOVOS_POR_COLETA = 6     // quantos dias antigos preenche por coleta (o histórico completa em poucas horas)
export const MIDIAS_DO_FEED = 20           // últimas publicações do feed olhadas a cada coleta
export const DIAS_DE_FEED = 60             // publicação mais velha que isto já não muda: para de ser lida
export const MARGEM_MS = 4_000             // não começa uma etapa com menos que isto de prazo
const LOTE = 5                             // chamadas à Meta ao mesmo tempo

export type Produto = 'STORY' | 'REELS' | 'FEED'

/** As métricas que a Meta aceita para cada tipo de conteúdo (pedir uma que não vale derruba a chamada inteira). */
export const METRICAS: Record<Produto, string[]> = {
  STORY: ['reach', 'views', 'replies', 'navigation', 'profile_visits', 'follows', 'shares', 'total_interactions'],
  REELS: ['reach', 'views', 'likes', 'comments', 'saved', 'shares', 'total_interactions', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time'],
  FEED: ['reach', 'views', 'likes', 'comments', 'saved', 'shares', 'total_interactions', 'profile_visits', 'follows'],
}
export const METRICAS_DA_CONTA = ['reach', 'views', 'profile_views', 'accounts_engaged', 'total_interactions', 'likes', 'comments',
  'shares', 'saves', 'replies', 'profile_links_taps', 'website_clicks']

export type Midia = { id: string; produto: Produto; tipo: string; publicadoEm: string; link: string | null }
type Numeros = Record<string, number | Record<string, number>>
type Bruto = Record<string, unknown>

export type LinhaMidia = {
  filial_id: string; ig_media_id: string; produto: Produto; tipo_midia: string; publicado_em: string; link: string | null
  fila_id: string | null; titulo: string | null; dados: unknown
  poucos_espectadores: boolean; numeros?: Numeros; coletado_em: string
}
export type LinhaDia = {
  filial_id: string; dia: string; numeros: Numeros; coletado_em: string
  seguidores?: number; seguindo?: number; publicacoes?: number
}

export type DepsMetricas = {
  agora(): Date
  /** Lojas com a fila ligada. */
  lojas(): Promise<{ filialId: string; igUserId: string | null; metricasEm: string | null }[]>
  /** Marca a coleta como começada agora, só se ninguém marcou desde `anterior`. False = outra chamada levou. */
  reservarColeta(filialId: string, anterior: string | null, agoraIso: string): Promise<boolean>
  /** Desfaz a marca (nada foi coletado): o próximo toque do relógio tenta de novo. */
  devolverColeta(filialId: string, anterior: string | null): Promise<void>
  igUserId(filialId: string): Promise<string>
  meta: {
    conta(igId: string): Promise<{ seguidores: number; seguindo: number; publicacoes: number }>
    stories(igId: string): Promise<Midia[]>
    midias(igId: string, max: number): Promise<Midia[]>
    metricasDaMidia(midiaId: string, metricas: string[]): Promise<Bruto>
    navegacaoDoStory(midiaId: string): Promise<Bruto>
    totaisDaConta(igId: string, desde: number, ate: number, metricas: string[]): Promise<Bruto>
    divisaoDaConta(igId: string, desde: number, ate: number, metricas: string[], por: string): Promise<Bruto>
    novosSeguidores(igId: string, desde: number, ate: number): Promise<Bruto>
  }
  /** Itens da fila publicados com estes ids de mídia, por id de mídia. */
  itensDaFila(filialId: string, midiaIds: string[]): Promise<Record<string, { id: string; titulo: string; dados: unknown }>>
  /** Dias da conta já gravados, a partir de `desde` (AAAA-MM-DD). */
  diasGravados(filialId: string, desde: string): Promise<string[]>
  gravarMidia(linha: LinhaMidia): Promise<void>
  gravarDia(linha: LinhaDia): Promise<void>
}

// ---------- regras puras ----------

/** Já passou o intervalo desde a última coleta (ou nunca houve, ou a data gravada não se lê). */
export function deveColetar(ultima: string | null, agora: Date): boolean {
  const t = ultima ? Date.parse(ultima) : NaN
  return Number.isNaN(t) || agora.getTime() - t >= INTERVALO_COLETA_MIN * 60_000
}

const DIA_MS = 86_400_000
const VIRADA_MS = 8 * 3_600_000   // o dia da Meta vira às 08:00 UTC (meia-noite do Pacífico, 05:00 de Brasília)
const dataIso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** O dia da Meta em que `agora` cai, como AAAA-MM-DD (a data em que esse dia começa). */
export function diaDaMeta(agora: Date): string {
  return dataIso(agora.getTime() - VIRADA_MS)
}

/**
 * Começo e fim do dia da Meta, em segundos, como a API pede em since/until.
 * A Meta devolve todo dia cuja virada cai dentro de since..until (o "end_time" que ela mostra é, na prática,
 * o começo do dia). Terminar exatamente na virada seguinte traria dois dias somados: a janela para 1 s antes.
 */
export function janelaDoDia(dia: string): { desde: number; ate: number } {
  const desde = (Date.parse(dia + 'T00:00:00Z') + VIRADA_MS) / 1000
  return { desde, ate: desde + 86_399 }
}

/**
 * Dias da conta a ler nesta coleta: hoje e ontem sempre (os números do dia ainda mexem), mais os dias
 * antigos que faltam no banco, do mais novo para o mais velho, no máximo `maxNovos`.
 */
export function diasParaColetar(agora: Date, gravados: string[], maxNovos: number): string[] {
  const hoje = Date.parse(diaDaMeta(agora) + 'T00:00:00Z')
  const tem = new Set(gravados)
  const dias = [dataIso(hoje), dataIso(hoje - DIA_MS)]
  for (let i = 2, novos = 0; i <= DIAS_PARA_TRAS && novos < maxNovos; i++) {
    const dia = dataIso(hoje - i * DIA_MS)
    if (!tem.has(dia)) { dias.push(dia); novos++ }
  }
  return dias
}

const lista = (r: Bruto): Bruto[] => (Array.isArray(r?.data) ? (r.data as Bruto[]) : [])

/** Métrica → valor. A Meta responde em `values[0].value` (mídia) ou em `total_value.value` (conta). */
export function lerMetricas(resposta: Bruto): Record<string, number> {
  const numeros: Record<string, number> = {}
  for (const item of lista(resposta)) {
    const total = (item.total_value as Bruto | undefined)?.value
    const valores = item.values as Bruto[] | undefined
    const valor = typeof total === 'number' ? total : Array.isArray(valores) ? valores[0]?.value : undefined
    if (typeof item.name === 'string' && typeof valor === 'number') numeros[item.name] = valor
  }
  return numeros
}

/** Métrica → { fatia → valor }, para as respostas pedidas com `breakdown`. */
export function lerDivisao(resposta: Bruto): Record<string, Record<string, number>> {
  const saida: Record<string, Record<string, number>> = {}
  for (const item of lista(resposta)) {
    const divisoes = (item.total_value as Bruto | undefined)?.breakdowns as Bruto[] | undefined
    if (typeof item.name !== 'string' || !Array.isArray(divisoes)) continue
    const fatias: Record<string, number> = {}
    for (const r of (Array.isArray(divisoes[0]?.results) ? (divisoes[0].results as Bruto[]) : [])) {
      const chave = Array.isArray(r.dimension_values) ? (r.dimension_values as unknown[]).join('/') : ''
      if (chave && typeof r.value === 'number') fatias[chave] = r.value
    }
    saida[item.name] = fatias
  }
  return saida
}

/** A Meta não entrega número de story com menos de 5 espectadores. O código do erro (10) é o mesmo da falta de permissão: vale a mensagem. */
export function poucosEspectadores(e: unknown): boolean {
  return e instanceof Error && /not enough viewers/i.test(e.message)
}

// ---------- a coleta ----------

const registrar = (onde: string, e: unknown) => console.error('[métricas]', onde, e instanceof Error ? e.message.slice(0, 200) : e)

export type ResumoDaColeta = { lojas: number; midias: number; dias: number; falhas: number }

/** Uma coleta, dentro de `limiteMs`. Primeiro o que se perde (stories e a fotografia dos seguidores), depois o resto. */
export async function coletar(deps: DepsMetricas, limiteMs: number): Promise<ResumoDaColeta> {
  const prazo = deps.agora().getTime() + limiteMs
  const cabe = () => deps.agora().getTime() + MARGEM_MS <= prazo
  const resumo: ResumoDaColeta = { lojas: 0, midias: 0, dias: 0, falhas: 0 }

  for (const loja of await deps.lojas()) {
    const agora = deps.agora()
    if (!cabe() || !deveColetar(loja.metricasEm, agora)) continue
    if (!(await deps.reservarColeta(loja.filialId, loja.metricasEm, agora.toISOString()))) continue
    resumo.lojas++
    const antes = { midias: resumo.midias, dias: resumo.dias, falhas: resumo.falhas }
    const coletadoEm = agora.toISOString()

    try {
      const igId = loja.igUserId ?? await deps.igUserId(loja.filialId)

      // Uma mídia: lê os números e grava a linha. Story sem espectadores suficientes fica marcado, sem números.
      const umaMidia = async (m: Midia, daFila: { id: string; titulo: string; dados: unknown } | undefined) => {
        const linha: LinhaMidia = {
          filial_id: loja.filialId, ig_media_id: m.id, produto: m.produto, tipo_midia: m.tipo, publicado_em: m.publicadoEm, link: m.link,
          fila_id: daFila?.id ?? null, titulo: daFila?.titulo ?? null, dados: daFila?.dados ?? null,
          poucos_espectadores: false, coletado_em: coletadoEm,
        }
        try {
          const [bruto, navegacao] = await Promise.all([
            deps.meta.metricasDaMidia(m.id, METRICAS[m.produto]),
            m.produto === 'STORY' ? deps.meta.navegacaoDoStory(m.id).catch(() => null) : null,
          ])
          linha.numeros = { ...lerMetricas(bruto), ...(navegacao ? lerDivisao(navegacao).navigation : {}) }
        } catch (e) {
          if (!poucosEspectadores(e)) throw e
          linha.poucos_espectadores = true
        }
        await deps.gravarMidia(linha)
      }
      const variasMidias = async (midias: Midia[], daFila: Record<string, { id: string; titulo: string; dados: unknown }>) => {
        for (let i = 0; i < midias.length && cabe(); i += LOTE) {
          const feitas = await Promise.allSettled(midias.slice(i, i + LOTE).map((m) => umaMidia(m, daFila[m.id])))
          for (const f of feitas) {
            if (f.status === 'fulfilled') resumo.midias++
            else { resumo.falhas++; registrar('mídia', f.reason) }
          }
        }
      }

      // 1. Stories no ar: o único número que se perde para sempre
      try {
        const stories = await deps.meta.stories(igId)
        const daFila = stories.length ? await deps.itensDaFila(loja.filialId, stories.map((s) => s.id)) : {}
        await variasMidias(stories, daFila)
      } catch (e) { resumo.falhas++; registrar('stories', e) }

      // 2. A conta, dia a dia. Hoje leva a fotografia dos seguidores (a Meta não conta quantos eram em dia passado).
      const umDia = async (dia: string, hoje: boolean) => {
        const { desde, ate: fim } = janelaDoDia(dia)
        const ate = Math.min(fim, Math.floor(deps.agora().getTime() / 1000))
        const [conta, totais, porTipo, porSeguidor, novos] = await Promise.all([
          hoje ? deps.meta.conta(igId) : null,
          deps.meta.totaisDaConta(igId, desde, ate, METRICAS_DA_CONTA),
          deps.meta.divisaoDaConta(igId, desde, ate, ['reach', 'views'], 'media_product_type'),
          deps.meta.divisaoDaConta(igId, desde, ate, ['reach'], 'follow_type'),
          deps.meta.novosSeguidores(igId, desde, ate).catch(() => null),   // não existe para o dia corrente nem além de 30 dias
        ])
        const tipos = lerDivisao(porTipo)
        const numeros: Numeros = { ...lerMetricas(totais), ...(novos ? lerMetricas(novos) : {}) }
        if (tipos.reach) numeros.reach_por_tipo = tipos.reach
        if (tipos.views) numeros.views_por_tipo = tipos.views
        const seguidor = lerDivisao(porSeguidor).reach
        if (seguidor) numeros.reach_por_seguidor = seguidor
        await deps.gravarDia({ filial_id: loja.filialId, dia, numeros, coletado_em: coletadoEm, ...(conta ?? {}) })
      }
      let dias: string[] = []
      try {
        const hoje = diaDaMeta(agora)
        const primeiro = dataIso(Date.parse(hoje + 'T00:00:00Z') - DIAS_PARA_TRAS * DIA_MS)
        dias = diasParaColetar(agora, await deps.diasGravados(loja.filialId, primeiro), DIAS_NOVOS_POR_COLETA)
      } catch (e) { resumo.falhas++; registrar('dias gravados', e) }
      const diasDaVez = async (lote: string[]) => {
        for (const dia of lote) {
          if (!cabe()) break
          try { await umDia(dia, dia === dias[0]); resumo.dias++ } catch (e) { resumo.falhas++; registrar('dia ' + dia, e) }
        }
      }
      await diasDaVez(dias.slice(0, 2))

      // 3. Reels e posts recentes
      if (cabe()) {
        try {
          const limite = agora.getTime() - DIAS_DE_FEED * DIA_MS
          const midias = (await deps.meta.midias(igId, MIDIAS_DO_FEED)).filter((m) => Date.parse(m.publicadoEm) >= limite)
          await variasMidias(midias, {})
        } catch (e) { resumo.falhas++; registrar('feed', e) }
      }

      // 4. Dias antigos que faltam
      await diasDaVez(dias.slice(2))
    } catch (e) {
      resumo.falhas++
      registrar('coleta', e)
    }

    // Nada entrou e houve erro (Meta ou banco fora do ar): devolve a marca para o próximo toque tentar de novo
    if (resumo.midias === antes.midias && resumo.dias === antes.dias && resumo.falhas > antes.falhas) {
      try { await deps.devolverColeta(loja.filialId, loja.metricasEm) } catch (e) { registrar('devolver', e) }
    }
  }
  return resumo
}
