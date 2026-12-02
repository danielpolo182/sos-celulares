// Conferência da coleta de métricas do Instagram, com banco e Meta de mentira, em memória.
// Rodar: node --no-warnings src/lib/marketing/conferir-metricas.mjs
// Nada aqui toca no Instagram nem no Supabase. As respostas de mentira copiam o formato real lido em 02/12/2026.
import assert from 'node:assert/strict'
import {
  deveColetar, diaDaMeta, janelaDoDia, diasParaColetar, lerMetricas, lerDivisao, poucosEspectadores, coletar,
  METRICAS, INTERVALO_COLETA_MIN, DIAS_PARA_TRAS,
} from './metricas.ts'

let feitos = 0
const caso = async (nome, fn) => { await fn(); feitos++; console.log('ok  ' + nome) }

// ---------- regras puras ----------

await caso('coleta de hora em hora: nunca coletou, coletou há pouco, coletou há uma hora', () => {
  const agora = new Date('2026-12-02T15:00:00Z')
  assert.equal(deveColetar(null, agora), true)
  assert.equal(deveColetar('2026-12-02T14:30:00Z', agora), false)
  assert.equal(deveColetar(new Date(agora.getTime() - INTERVALO_COLETA_MIN * 60_000).toISOString(), agora), true)
  assert.equal(deveColetar('2026-12-02T13:00:00Z', agora), true)
  assert.equal(deveColetar('data estragada', agora), true)
})

await caso('o dia da Meta vira às 08:00 UTC (05:00 de Brasília)', () => {
  assert.equal(diaDaMeta(new Date('2026-12-02T07:59:59Z')), '2026-12-01')
  assert.equal(diaDaMeta(new Date('2026-12-02T08:00:00Z')), '2026-12-02')
  assert.equal(diaDaMeta(new Date('2026-12-03T02:00:00Z')), '2026-12-02')
  const j = janelaDoDia('2026-12-01')
  assert.equal(j.desde, Date.parse('2026-12-01T08:00:00Z') / 1000)
  // A Meta devolve todo dia cuja virada cai dentro de since..until: terminar exatamente na virada seguinte
  // traria o dia seguinte somado (conferido em 02/12/2026). A janela para 1 segundo antes.
  assert.equal(j.ate, Date.parse('2026-12-02T08:00:00Z') / 1000 - 1)
})

await caso('dias a coletar: hoje e ontem sempre; dias antigos só os que faltam, do mais novo para o mais velho', () => {
  const agora = new Date('2026-12-02T15:00:00Z')
  const tudo = diasParaColetar(agora, [], 3)
  assert.deepEqual(tudo, ['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29', '2026-11-28'])
  const comAlguns = diasParaColetar(agora, ['2026-12-01', '2026-11-30', '2026-11-28'], 2)
  assert.deepEqual(comAlguns, ['2026-12-02', '2026-12-01', '2026-11-29', '2026-11-27'])
  // Volta o bastante para as 5 janelas de 7 dias da aba Resultados, e não além disso
  assert.equal(DIAS_PARA_TRAS, 35)
  const gravados = []
  for (let i = 2; i <= DIAS_PARA_TRAS; i++) gravados.push(new Date(Date.parse('2026-12-02T00:00:00Z') - i * 86_400_000).toISOString().slice(0, 10))
  assert.deepEqual(diasParaColetar(agora, gravados, 5), ['2026-12-02', '2026-12-01'])
})

await caso('lê as métricas nos dois formatos da Meta (values e total_value)', () => {
  const midia = { data: [
    { name: 'reach', period: 'lifetime', values: [{ value: 14 }] },
    { name: 'views', period: 'lifetime', values: [{ value: 21 }] },
  ] }
  assert.deepEqual(lerMetricas(midia), { reach: 14, views: 21 })
  const conta = { data: [
    { name: 'reach', period: 'day', total_value: { value: 104 } },
    { name: 'follows_and_unfollows', period: 'day', total_value: { breakdowns: [{ dimension_keys: ['follow_type'] }] } },
    { name: 'views', period: 'day', total_value: { value: 278 } },
  ] }
  assert.deepEqual(lerMetricas(conta), { reach: 104, views: 278 })
  assert.deepEqual(lerMetricas({}), {})
  assert.deepEqual(lerMetricas({ data: 'x' }), {})
})

await caso('lê a divisão (navegação do story, alcance por tipo de conteúdo)', () => {
  const nav = { data: [{ name: 'navigation', values: [{ value: 19 }], total_value: { value: 19, breakdowns: [{
    dimension_keys: ['story_navigation_action_type'], results: [
      { dimension_values: ['tap_back'], value: 1 }, { dimension_values: ['swipe_forward'], value: 2 },
      { dimension_values: ['tap_forward'], value: 14 }, { dimension_values: ['tap_exit'], value: 2 },
    ] }] } }] }
  assert.deepEqual(lerDivisao(nav), { navigation: { tap_back: 1, swipe_forward: 2, tap_forward: 14, tap_exit: 2 } })
  const tipos = { data: [
    { name: 'reach', total_value: { value: 104, breakdowns: [{ dimension_keys: ['media_product_type'], results: [
      { dimension_values: ['REEL'], value: 100 }, { dimension_values: ['STORY'], value: 17 }] }] } },
    { name: 'views', total_value: { value: 278, breakdowns: [{ dimension_keys: ['media_product_type'], results: [
      { dimension_values: ['REEL'], value: 149 }, { dimension_values: ['STORY'], value: 113 }] }] } },
  ] }
  assert.deepEqual(lerDivisao(tipos), { reach: { REEL: 100, STORY: 17 }, views: { REEL: 149, STORY: 113 } })
  // Dia sem nada: a Meta manda a divisão sem resultados
  assert.deepEqual(lerDivisao({ data: [{ name: 'reach', total_value: { breakdowns: [{ dimension_keys: ['follow_type'] }] } }] }), { reach: {} })
})

await caso('"menos de 5 espectadores" é reconhecido pela mensagem, não pelo código (o 10 também é falta de permissão)', () => {
  assert.equal(poucosEspectadores(new Error('(#10) Not enough viewers for the media to show insights')), true)
  assert.equal(poucosEspectadores(new Error('(#10) Application does not have permission for this action')), false)
  assert.equal(poucosEspectadores('texto'), false)
})

// ---------- a coleta, com mundo de mentira ----------

const AGORA = Date.parse('2026-12-02T15:00:00Z')
const resposta = (obj) => ({ data: Object.entries(obj).map(([name, value]) => ({ name, values: [{ value }] })) })
const totais = (obj) => ({ data: Object.entries(obj).map(([name, value]) => ({ name, total_value: { value } })) })
const divisao = (metrica, chave, obj) => ({ name: metrica, total_value: { breakdowns: [{ dimension_keys: [chave],
  results: Object.entries(obj).map(([k, value]) => ({ dimension_values: [k], value })) }] } })

function mundo(roteiro = {}) {
  let relogio = AGORA
  const chamadas = { meta: 0, midias: [], dias: [], reservas: 0, devolucoes: 0 }
  const lojas = roteiro.lojas ?? [{ filialId: 'F', igUserId: 'IG1', metricasEm: roteiro.metricasEm ?? null }]
  const gravado = { midias: new Map(), dias: new Map() }
  const meta = async (fn) => {
    chamadas.meta++
    relogio += roteiro.custoMs ?? 0
    if (roteiro.metaFora) throw new Error('sem resposta da Meta')
    return fn()
  }
  const deps = {
    agora: () => new Date(relogio),
    lojas: async () => lojas,
    reservarColeta: async (filialId) => { chamadas.reservas++; return !roteiro.reservaPerdida },
    devolverColeta: async () => { chamadas.devolucoes++ },
    igUserId: async () => 'IG1',
    meta: {
      conta: () => meta(() => { if (roteiro.metaFora) throw new Error('sem resposta da Meta'); return { seguidores: 586, seguindo: 745, publicacoes: 10 } }),
      stories: () => meta(() => {
        if (roteiro.metaFora) throw new Error('sem resposta da Meta')
        return roteiro.stories ?? [
          { id: 'S1', produto: 'STORY', tipo: 'VIDEO', publicadoEm: '2026-12-01T21:00:00+0000', link: 'https://ig/s1' },
          { id: 'S2', produto: 'STORY', tipo: 'VIDEO', publicadoEm: '2026-12-02T10:30:00+0000', link: null },
        ]
      }),
      midias: () => meta(() => {
        if (roteiro.metaFora) throw new Error('sem resposta da Meta')
        return roteiro.midias ?? [
          { id: 'R1', produto: 'REELS', tipo: 'VIDEO', publicadoEm: '2026-12-01T18:19:00+0000', link: 'https://ig/r1' },
          { id: 'P1', produto: 'FEED', tipo: 'CAROUSEL_ALBUM', publicadoEm: '2026-11-26T12:00:00+0000', link: 'https://ig/p1' },
          { id: 'P0', produto: 'FEED', tipo: 'IMAGE', publicadoEm: '2019-05-01T12:00:00+0000', link: 'https://ig/p0' },
        ]
      }),
      metricasDaMidia: (id, lista) => meta(() => {
        chamadas.midias.push([id, lista.join(',')])
        if (id === 'S2') throw new Error('(#10) Not enough viewers for the media to show insights')
        if (id === roteiro.midiaComErro) throw new Error('(#100) qualquer outro erro')
        if (id === 'S1') return resposta({ reach: 10, views: 10, replies: 0, navigation: 9, profile_visits: 0, follows: 0, shares: 0, total_interactions: 0 })
        if (id === 'R1') return resposta({ reach: 100, views: 149, likes: 11, comments: 2, saved: 0, shares: 1, total_interactions: 14, ig_reels_avg_watch_time: 6328, ig_reels_video_view_total_time: 683491 })
        return resposta({ reach: 20, views: 39, likes: 5, comments: 0, saved: 0, shares: 0, total_interactions: 5, profile_visits: 0, follows: 0 })
      }),
      navegacaoDoStory: (id) => meta(() => {
        if (roteiro.navegacaoFalha) throw new Error('falhou')
        return { data: [divisao('navigation', 'story_navigation_action_type', { tap_forward: 7, tap_exit: 1, swipe_forward: 1 })] }
      }),
      totaisDaConta: (ig, desde, ate) => meta(() => {
        chamadas.dias.push(new Date(desde * 1000).toISOString().slice(0, 10))
        if (roteiro.diaComErro && desde === janelaDoDia(roteiro.diaComErro).desde) throw new Error('falhou')
        return totais({ reach: 104, views: 278, profile_views: 4, accounts_engaged: 13, total_interactions: 27, likes: 23, comments: 2, shares: 1, saves: 0, replies: 0, profile_links_taps: 0, website_clicks: 0 })
      }),
      divisaoDaConta: (ig, desde, ate, metricas, por) => meta(() => ({ data: por === 'media_product_type'
        ? [divisao('reach', por, { REEL: 100, STORY: 17 }), divisao('views', por, { REEL: 149, STORY: 113 })]
        : [divisao('reach', por, { FOLLOWER: 49, NON_FOLLOWER: 56 })] })),
      novosSeguidores: (ig, desde) => meta(() => {
        if (desde === janelaDoDia('2026-12-02').desde) throw new Error('o dia corrente não tem este número')
        return { data: [{ name: 'follower_count', values: [{ value: 3, end_time: 'x' }] }] }
      }),
    },
    itensDaFila: async (filialId, ids) => (ids.includes('S1')
      ? { S1: { id: 'fila-1', titulo: 'OS 656 · Galaxy A14', dados: { os: 656, servicos: [{ nome: 'tela', preco: 180 }] } } } : {}),
    diasGravados: async () => roteiro.diasGravados ?? [],
    gravarMidia: async (linha) => {
      if (roteiro.bancoFora) throw new Error('banco fora do ar')
      gravado.midias.set(linha.ig_media_id, { ...(gravado.midias.get(linha.ig_media_id) ?? {}), ...linha })
    },
    gravarDia: async (linha) => {
      if (roteiro.bancoFora) throw new Error('banco fora do ar')
      gravado.dias.set(linha.dia, { ...(gravado.dias.get(linha.dia) ?? {}), ...linha })
    },
  }
  return { deps, chamadas, gravado, avancar: (ms) => { relogio += ms } }
}

await caso('coleta completa: stories, conta do dia, feed e dias antigos', async () => {
  const m = mundo()
  const r = await coletar(m.deps, 60_000)
  assert.equal(r.lojas, 1)
  assert.equal(r.midias, 4)          // S1, S2, R1, P1 (P0 é velho demais e fica de fora)
  assert.equal(r.falhas, 0)
  assert.equal(m.chamadas.reservas, 1)

  const s1 = m.gravado.midias.get('S1')
  assert.equal(s1.filial_id, 'F')
  assert.equal(s1.produto, 'STORY')
  assert.equal(s1.publicado_em, '2026-12-01T21:00:00+0000')
  assert.equal(s1.fila_id, 'fila-1')
  assert.equal(s1.titulo, 'OS 656 · Galaxy A14')
  assert.deepEqual(s1.dados, { os: 656, servicos: [{ nome: 'tela', preco: 180 }] })
  assert.equal(s1.poucos_espectadores, false)
  assert.deepEqual(s1.numeros, { reach: 10, views: 10, replies: 0, navigation: 9, profile_visits: 0, follows: 0, shares: 0, total_interactions: 0,
    tap_forward: 7, tap_exit: 1, swipe_forward: 1 })
  assert.equal(s1.coletado_em, new Date(AGORA).toISOString())

  // Story com menos de 5 espectadores: fica marcado, sem números, e sem estar ligado à fila
  const s2 = m.gravado.midias.get('S2')
  assert.equal(s2.poucos_espectadores, true)
  assert.equal('numeros' in s2, false)
  assert.equal(s2.fila_id, null)

  assert.equal(m.gravado.midias.get('R1').numeros.ig_reels_avg_watch_time, 6328)
  assert.equal(m.gravado.midias.get('P1').numeros.reach, 20)
  assert.equal(m.gravado.midias.has('P0'), false)
  // Cada tipo de conteúdo pede só as métricas que a Meta aceita para ele
  assert.deepEqual(m.chamadas.midias.find(([id]) => id === 'S1')[1], METRICAS.STORY.join(','))
  assert.deepEqual(m.chamadas.midias.find(([id]) => id === 'R1')[1], METRICAS.REELS.join(','))
  assert.deepEqual(m.chamadas.midias.find(([id]) => id === 'P1')[1], METRICAS.FEED.join(','))

  // Conta: hoje leva a fotografia dos seguidores; os outros dias não (não dá para saber quantos eram)
  const hoje = m.gravado.dias.get('2026-12-02')
  assert.equal(hoje.seguidores, 586)
  assert.equal(hoje.seguindo, 745)
  assert.equal(hoje.publicacoes, 10)
  assert.equal(hoje.numeros.reach, 104)
  assert.deepEqual(hoje.numeros.reach_por_tipo, { REEL: 100, STORY: 17 })
  assert.deepEqual(hoje.numeros.views_por_tipo, { REEL: 149, STORY: 113 })
  assert.deepEqual(hoje.numeros.reach_por_seguidor, { FOLLOWER: 49, NON_FOLLOWER: 56 })
  assert.equal('follower_count' in hoje.numeros, false)      // a Meta não dá o do dia corrente; não é falha
  const ontem = m.gravado.dias.get('2026-12-01')
  assert.equal('seguidores' in ontem, false)
  assert.equal(ontem.numeros.follower_count, 3)
  assert.equal(r.dias, m.gravado.dias.size)
  assert.ok(m.gravado.dias.size > 2, 'também preencheu dias antigos que faltavam')
})

await caso('não coleta de novo antes de uma hora', async () => {
  const m = mundo({ metricasEm: new Date(AGORA - 20 * 60_000).toISOString() })
  const r = await coletar(m.deps, 60_000)
  assert.deepEqual(r, { lojas: 0, midias: 0, dias: 0, falhas: 0 })
  assert.equal(m.chamadas.meta, 0)
  assert.equal(m.chamadas.reservas, 0)
})

await caso('duas chamadas ao mesmo tempo: quem perde a reserva não coleta', async () => {
  const m = mundo({ reservaPerdida: true })
  const r = await coletar(m.deps, 60_000)
  assert.equal(r.lojas, 0)
  assert.equal(m.chamadas.meta, 0)
})

await caso('dias antigos já gravados não são lidos de novo; hoje e ontem sempre', async () => {
  const antigos = []
  for (let i = 2; i <= DIAS_PARA_TRAS; i++) antigos.push(new Date(Date.parse('2026-12-02T00:00:00Z') - i * 86_400_000).toISOString().slice(0, 10))
  const m = mundo({ diasGravados: ['2026-12-02', '2026-12-01', ...antigos] })
  await coletar(m.deps, 60_000)
  assert.deepEqual(m.chamadas.dias.sort(), ['2026-12-01', '2026-12-02'])
})

await caso('erro em uma mídia ou em um dia não derruba o resto', async () => {
  const m = mundo({ midiaComErro: 'R1', diaComErro: '2026-12-01' })
  const r = await coletar(m.deps, 60_000)
  assert.equal(m.gravado.midias.has('R1'), false)
  assert.equal(m.gravado.midias.has('P1'), true)
  assert.equal(m.gravado.dias.has('2026-12-01'), false)
  assert.equal(m.gravado.dias.has('2026-12-02'), true)
  assert.equal(r.falhas, 2)
  assert.equal(m.chamadas.devolucoes, 0)
})

await caso('navegação dividida falhou: o story é gravado mesmo assim, só sem a divisão', async () => {
  const m = mundo({ navegacaoFalha: true })
  await coletar(m.deps, 60_000)
  assert.deepEqual(Object.keys(m.gravado.midias.get('S1').numeros).includes('tap_forward'), false)
  assert.equal(m.gravado.midias.get('S1').numeros.reach, 10)
})

await caso('Meta fora do ar: nada gravado e a reserva é devolvida para tentar no próximo toque', async () => {
  const m = mundo({ metaFora: true })
  const r = await coletar(m.deps, 60_000)
  assert.equal(r.midias, 0)
  assert.equal(r.dias, 0)
  assert.ok(r.falhas > 0)
  assert.equal(m.chamadas.devolucoes, 1)
})

await caso('banco fora do ar: conta as falhas e devolve a reserva', async () => {
  const m = mundo({ bancoFora: true })
  const r = await coletar(m.deps, 60_000)
  assert.equal(r.midias, 0)
  assert.ok(r.falhas > 0)
  assert.equal(m.chamadas.devolucoes, 1)
})

await caso('prazo curto: os stories vêm primeiro, o que não coube fica para a próxima hora', async () => {
  const m = mundo({ custoMs: 2_000 })     // cada chamada à Meta "demora" 2 s
  const r = await coletar(m.deps, 9_000)
  assert.equal(m.gravado.midias.has('S1'), true, 'os stories são a primeira coisa')
  assert.equal(m.gravado.midias.has('R1'), false, 'o feed não coube')
  assert.ok(r.dias < 5)
})

console.log(`\n${feitos} conferências passaram.`)
