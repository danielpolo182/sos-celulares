// src/lib/marketing/resultados.ts
// Cálculos da aba Resultados (página Aprovações): transforma o que a coleta gravou (metricas.ts) e as contagens
// do OctaOS no painel que a tela desenha. Regras de leitura combinadas com a equipe de marketing em 02/12/2026
// (docs/marketing/panorama-de-indicadores.md): sempre 7 dias contra a média das semanas anteriores, mediana
// em vez de média, somar antes de dividir, "menos de 5" nunca vira zero, e aviso quando há pouco dado.
// Módulo puro, sem dependências do projeto: conferir-resultados.mjs o carrega direto.

export const SEMANAS = 5                 // os últimos 7 dias mais 4 janelas anteriores
export const MIN_PARA_COMPARAR = 8       // menos stories que isto num grupo: "poucos dados"
export const ULTIMOS_STORIES = 20
const TOLERANCIA_ANTES_MIN = 5           // o story da grade sai alguns minutos depois do horário (relógio de 5 min + Meta)
const TOLERANCIA_DEPOIS_MIN = 30
const ABAIXO_DE_5 = 4                    // quanto vale, na mediana, um story que a Meta não quis medir
const REGIAO = ['Curitiba', 'Pinhais', 'Almirante Tamandaré', 'Campina Grande do Sul', 'Quatro Barras']

// A mesma virada de dia da coleta (metricas.ts: diaDaMeta e janelaDoDia). Repetida aqui para o módulo ficar sem
// dependências; conferir-resultados.mjs confere que as duas contas batem.
const DIA_MS = 86_400_000
const VIRADA_MS = 8 * 3_600_000
const dataIso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const meiaNoite = (dia: string) => Date.parse(dia + 'T00:00:00Z')

export type Janela = { inicio: string; fim: string; desde: number; ate: number }
export type DiaDaConta = { dia: string; seguidores: number | null; numeros: Record<string, unknown> | null }
export type MidiaMedida = {
  ig_media_id: string; produto: string; publicado_em: string | null; link: string | null; fila_id: string | null
  titulo: string | null; dados: unknown; numeros: Record<string, unknown> | null; poucos_espectadores: boolean
}
export type Comparado = { atual: number | null; media: number | null }
export type Entrada = {
  agora: Date
  horarios: string[]
  dias: DiaDaConta[]
  midias: MidiaMedida[]
  /** Contagens por janela, da mais recente para a mais antiga. null = janela sem registro confiável. */
  os: (number | null)[]
  /** Contatos novos no WhatsApp (contatosNovos), já sem as janelas anteriores ao começo do registro. */
  contatos: (number | null)[]
  /** Contas únicas alcançadas em cada janela, lidas da Meta na hora. null = não deu para ler. */
  alcance: ({ total: number; naoSeguidores: number | null } | null)[]
  cidades: Record<string, number> | null
  coletadoEm: string | null
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const arredondar = (v: number) => Math.round(v * 10) / 10

/** Janelas de 7 dias da Meta, da mais recente (termina hoje) para a mais antiga. `desde`/`ate` em segundos. */
export function janelas(agora: Date, quantas = SEMANAS): Janela[] {
  const hoje = meiaNoite(dataIso(agora.getTime() - VIRADA_MS))
  return Array.from({ length: quantas }, (_, k) => {
    const fim = hoje - 7 * k * DIA_MS, inicio = fim - 6 * DIA_MS
    return { inicio: dataIso(inicio), fim: dataIso(fim), desde: (inicio + VIRADA_MS) / 1000, ate: (fim + VIRADA_MS + DIA_MS) / 1000 - 1 }
  })
}

export function mediana(valores: number[]): number | null {
  if (!valores.length) return null
  const v = [...valores].sort((a, b) => a - b), meio = Math.floor(v.length / 2)
  return v.length % 2 ? v[meio] : (v[meio - 1] + v[meio]) / 2
}

/** Em que horário da grade o story saiu (hora de Brasília); null quando foi publicado fora dela. */
export function horarioDaGrade(publicadoEm: string, horarios: string[]): string | null {
  const t = Date.parse(publicadoEm.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
  if (Number.isNaN(t)) return null
  const brasilia = new Date(t - 3 * 3_600_000)      // Brasília não tem horário de verão
  const minutos = brasilia.getUTCHours() * 60 + brasilia.getUTCMinutes()
  for (const h of horarios) {
    const [hh, mm] = h.split(':').map(Number)
    const atraso = minutos - (hh * 60 + mm)
    if (atraso >= -TOLERANCIA_ANTES_MIN && atraso <= TOLERANCIA_DEPOIS_MIN) return h
  }
  return null
}

/** "tela LCD sem aro" ou "tela LCD com aro + conector de carga", a partir dos dados que a fila guardou. */
export function nomeDoServico(dados: unknown): string | null {
  const servicos = (dados as { servicos?: unknown } | null)?.servicos
  if (!Array.isArray(servicos)) return null
  const nomes = servicos.map((s) => (s as { nome?: unknown })?.nome).filter((n): n is string => typeof n === 'string' && !!n.trim())
  return nomes.length ? nomes.join(' + ') : null
}

/** Últimos 7 dias contra a média das janelas anteriores que têm dado. */
export function comparar(valores: (number | null)[]): Comparado {
  const anteriores = valores.slice(1).filter((v): v is number => v !== null)
  return {
    atual: valores[0] ?? null,
    media: anteriores.length ? arredondar(anteriores.reduce((a, b) => a + b, 0) / anteriores.length) : null,
  }
}

/** Uma conversa do WhatsApp e a direção da mensagem mais antiga dela ('entrada', 'saida' ou null se não tem mensagem). */
export type ConversaCriada = { telefone: string | null; criadoEm: string; primeira: string | null }

// DDD + os 8 últimos dígitos: o mesmo número com ou sem 55 e com ou sem o nono dígito dá a mesma chave
const chaveDoTelefone = (telefone: string | null): string => {
  let d = (telefone ?? '').replace(/\D/g, '')
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2)
  return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : ''
}

/**
 * Contatos novos por janela: conversas criadas na janela cuja primeira mensagem é de entrada, isto é, a pessoa
 * procurou a loja. Ficam de fora as conversas que o sistema ou a loja abriram (aviso de OS, consulta do agente,
 * mensagem enviada pelo celular) e a do WhatsApp do responsável.
 */
export function contatosNovos(conversas: ConversaCriada[], js: Janela[], telefonesDoResponsavel: string[] = []): number[] {
  const fora = new Set(telefonesDoResponsavel.map(chaveDoTelefone).filter(Boolean))
  const total = js.map(() => 0)
  for (const c of conversas) {
    if (c.primeira !== 'entrada' || fora.has(chaveDoTelefone(c.telefone))) continue
    const t = Math.floor(Date.parse(c.criadoEm) / 1000)      // a janela termina num segundo inteiro: a fração pertence a ele
    const k = js.findIndex((j) => t >= j.desde && t <= j.ate)
    if (k >= 0) total[k]++
  }
  return total
}

const tempo = (iso: string | null) => (iso ? Date.parse(iso.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) || 0 : 0)

/** Resumo de um grupo de stories: mediana do alcance (com "<5" valendo 4) e saídas somadas antes de dividir. */
function grupoDeStories(stories: MidiaMedida[]) {
  const alcances = stories.map((s) => (s.poucos_espectadores ? ABAIXO_DE_5 : num(s.numeros?.reach)))
  const med = mediana(alcances)
  const medidos = stories.filter((s) => !s.poucos_espectadores)
  const abaixoDe5 = med !== null && med < 5 && stories.some((s) => s.poucos_espectadores)
  return {
    n: stories.length,
    alcanceMediano: abaixoDe5 ? null : med,
    abaixoDe5,
    saidas: medidos.reduce((a, s) => a + num(s.numeros?.tap_exit) + num(s.numeros?.swipe_forward), 0),
    views: medidos.reduce((a, s) => a + num(s.numeros?.views), 0),
    visitas: medidos.reduce((a, s) => a + num(s.numeros?.profile_visits), 0),
    poucos: stories.length < MIN_PARA_COMPARAR,
  }
}

export function montarResultados(e: Entrada) {
  const js = janelas(e.agora, SEMANAS)
  const porDia = new Map(e.dias.map((d) => [d.dia, d]))
  const diasDa = (j: Janela) => {
    const dias: DiaDaConta[] = []
    for (let t = meiaNoite(j.inicio); t <= meiaNoite(j.fim); t += DIA_MS) {
      const d = porDia.get(dataIso(t))
      if (d) dias.push(d)
    }
    return dias
  }
  const somar = (dias: DiaDaConta[], chave: string) => dias.reduce((a, d) => a + num(d.numeros?.[chave]), 0)
  const tipo = (dias: DiaDaConta[], ...chaves: string[]) => dias.reduce((a, d) => {
    const t = (d.numeros?.reach_por_tipo ?? {}) as Record<string, unknown>
    return a + chaves.reduce((b, c) => b + num(t[c]), 0)
  }, 0)
  // Soma dos dias gravados numa janela: a mais recente vale com o que tiver; as anteriores, só completas
  const somaDaJanela = (k: number, chave: string): number | null => {
    const dias = diasDa(js[k])
    return dias.length === 0 || (k > 0 && dias.length < 7) ? null : somar(dias, chave)
  }

  // ----- topo -----
  const aoVivo = e.alcance[0] ?? null
  const alcance = aoVivo
    ? {
        ...comparar(js.map((_, k) => e.alcance[k]?.total ?? null)),
        naoSeguidoresPct: aoVivo.naoSeguidores !== null && aoVivo.total > 0 ? Math.round((aoVivo.naoSeguidores / aoVivo.total) * 100) : null,
        somaDosDias: false,
      }
    : { ...comparar(js.map((_, k) => somaDaJanela(k, 'reach'))), naoSeguidoresPct: null, somaDosDias: true }
  const topo = {
    contatos: comparar(js.map((_, k) => e.contatos[k] ?? null)),
    os: comparar(js.map((_, k) => e.os[k] ?? null)),
    alcance,
    toques: comparar(js.map((_, k) => somaDaJanela(k, 'profile_links_taps'))),
  }

  // ----- seguidores -----
  const serie = e.dias.filter((d) => typeof d.seguidores === 'number').map((d) => ({ dia: d.dia, total: d.seguidores as number }))
    .sort((a, b) => (a.dia < b.dia ? -1 : 1))
  const atual = serie.length ? serie[serie.length - 1].total : null
  const haSete = porDia.get(dataIso(meiaNoite(js[0].fim) - 7 * DIA_MS))?.seguidores
  const seguidores = {
    serie, atual,
    saldo7: atual !== null && typeof haSete === 'number' ? atual - haSete : null,
    novos7: somar(diasDa(js[0]), 'follower_count'),
  }

  // ----- alcance por tipo de conteúdo, da semana mais antiga para a mais nova -----
  const semanas = [...js].reverse().map((j) => {
    const dias = diasDa(j)
    return { inicio: j.inicio, fim: j.fim, dias: dias.length, story: tipo(dias, 'STORY'), reels: tipo(dias, 'REEL'), posts: tipo(dias, 'POST', 'CAROUSEL_CONTAINER') }
  })

  // ----- stories -----
  const stories = e.midias.filter((m) => m.produto === 'STORY' && m.publicado_em)
    .sort((a, b) => tempo(b.publicado_em) - tempo(a.publicado_em))
  const porHorario = new Map<string, MidiaMedida[]>(e.horarios.map((h) => [h, []]))
  const fora: MidiaMedida[] = []
  const porServico = new Map<string, MidiaMedida[]>()
  for (const s of stories) {
    const h = horarioDaGrade(s.publicado_em as string, e.horarios)
    if (h) porHorario.get(h)!.push(s); else fora.push(s)
    const servico = s.fila_id ? nomeDoServico(s.dados) : null
    if (servico) porServico.set(servico, [...(porServico.get(servico) ?? []), s])
  }
  const horarios = [...porHorario].map(([horario, lista]) => ({ horario, ...grupoDeStories(lista) }))
  if (fora.length) horarios.push({ horario: 'fora', ...grupoDeStories(fora) })
  const servicos = [...porServico].map(([servico, lista]) => ({ servico, ...grupoDeStories(lista) })).sort((a, b) => b.n - a.n)

  const ultimos = stories.slice(0, ULTIMOS_STORIES).map((s) => ({
    publicadoEm: s.publicado_em as string, titulo: s.titulo, servico: s.fila_id ? nomeDoServico(s.dados) : null, link: s.link,
    poucos: s.poucos_espectadores,
    alcance: s.poucos_espectadores ? null : num(s.numeros?.reach),
    views: s.poucos_espectadores ? null : num(s.numeros?.views),
    saidas: num(s.numeros?.tap_exit) + num(s.numeros?.swipe_forward),
    avancou: num(s.numeros?.tap_forward),
    visitas: num(s.numeros?.profile_visits),
    respostas: num(s.numeros?.replies),
  }))

  // ----- Reels -----
  const reels = e.midias.filter((m) => m.produto === 'REELS' && m.publicado_em)
    .sort((a, b) => tempo(b.publicado_em) - tempo(a.publicado_em))
    .map((m) => ({
      publicadoEm: m.publicado_em as string, link: m.link,
      alcance: num(m.numeros?.reach), views: num(m.numeros?.views),
      tempoMedioS: arredondar(num(m.numeros?.ig_reels_avg_watch_time) / 1000),
      compartilhamentos: num(m.numeros?.shares), salvos: num(m.numeros?.saved),
      curtidas: num(m.numeros?.likes), comentarios: num(m.numeros?.comments),
    }))

  // ----- cidades dos seguidores -----
  let cidades: { colombo: number; regiao: number; total: number; lista: { cidade: string; n: number }[] } | null = null
  if (e.cidades && Object.keys(e.cidades).length) {
    const lista = Object.entries(e.cidades).map(([nome, n]) => ({ cidade: nome.split(',')[0].trim(), n })).sort((a, b) => b.n - a.n)
    const soma = (nomes: string[]) => lista.filter((c) => nomes.includes(c.cidade)).reduce((a, c) => a + c.n, 0)
    cidades = { colombo: soma(['Colombo']), regiao: soma(REGIAO), total: atual ?? lista.reduce((a, c) => a + c.n, 0), lista: lista.slice(0, 6) }
  }

  return { coletadoEm: e.coletadoEm, janela: { inicio: js[0].inicio, fim: js[0].fim }, topo, seguidores, semanas, horarios, servicos, stories: ultimos, reels, cidades }
}

export type Resultados = ReturnType<typeof montarResultados>
