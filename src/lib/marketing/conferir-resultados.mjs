// Conferência dos cálculos da aba Resultados (página Aprovações). Tudo em memória.
// Rodar: node --no-warnings src/lib/marketing/conferir-resultados.mjs
import assert from 'node:assert/strict'
import { janelas, mediana, horarioDaGrade, nomeDoServico, comparar, contatosNovos, montarResultados, MIN_PARA_COMPARAR } from './resultados.ts'
import { diaDaMeta, janelaDoDia } from './metricas.ts'

let feitos = 0
const caso = (nome, fn) => { fn(); feitos++; console.log('ok  ' + nome) }
const AGORA = new Date('2026-12-02T15:00:00Z')
const HORARIOS = ['07:30', '12:00', '18:00', '20:30']

caso('janelas de 7 dias da Meta: a mais recente termina hoje, as outras vêm coladas atrás', () => {
  const j = janelas(AGORA, 5)
  assert.equal(j.length, 5)
  assert.equal(j[0].fim, diaDaMeta(AGORA))
  assert.equal(j[0].inicio, '2026-11-26')
  assert.equal(j[1].fim, '2026-11-25')
  assert.equal(j[1].inicio, '2026-11-19')
  assert.equal(j[4].inicio, '2026-10-29')
  // Mesma regra de virada da coleta (metricas.ts)
  assert.equal(j[0].desde, janelaDoDia('2026-11-26').desde)
  assert.equal(j[0].ate, janelaDoDia('2026-12-02').ate)
  assert.equal(j[1].ate + 1, j[0].desde)
})

caso('mediana', () => {
  assert.equal(mediana([]), null)
  assert.equal(mediana([7]), 7)
  assert.equal(mediana([3, 10, 12]), 10)
  assert.equal(mediana([10, 12, 14, 100]), 13)
})

caso('horário da grade: hora de Brasília, com tolerância; fora dela é "fora da grade"', () => {
  assert.equal(horarioDaGrade('2026-12-01T21:00:00+0000', HORARIOS), '18:00')
  assert.equal(horarioDaGrade('2026-12-01T23:31:40+0000', HORARIOS), '20:30')
  assert.equal(horarioDaGrade('2026-12-02T10:33:00+0000', HORARIOS), '07:30')
  assert.equal(horarioDaGrade('2026-12-01T15:00:00+0000', HORARIOS), '12:00')
  assert.equal(horarioDaGrade('2026-12-01T14:16:00+0000', HORARIOS), null)     // 11h16: postado por fora
  assert.equal(horarioDaGrade('2026-12-02T11:44:00+0000', HORARIOS), null)
})

caso('nome do serviço vem dos dados da fila; vários serviços viram um grupo só', () => {
  assert.equal(nomeDoServico({ servicos: [{ nome: 'tela LCD sem aro', preco: 180 }] }), 'tela LCD sem aro')
  assert.equal(nomeDoServico({ servicos: [{ nome: 'tela LCD com aro', preco: 230 }, { nome: 'conector de carga', preco: 80 }] }), 'tela LCD com aro + conector de carga')
  assert.equal(nomeDoServico(null), null)
  assert.equal(nomeDoServico({ servicos: [] }), null)
  assert.equal(nomeDoServico({ servicos: 'x' }), null)
})

caso('comparação: últimos 7 dias contra a média das janelas anteriores que têm dado', () => {
  assert.deepEqual(comparar([38, 37, 24, 37, 22]), { atual: 38, media: 30 })
  assert.deepEqual(comparar([5, null, 10, null, null]), { atual: 5, media: 10 })
  assert.deepEqual(comparar([5, null, null, null, null]), { atual: 5, media: null })
  assert.deepEqual(comparar([null, 3, 3, 3, 3]), { atual: null, media: 3 })
})

// ---------- contatos novos no WhatsApp ----------

const JS = janelas(AGORA, 5)
const conversa = (criadoEm, primeira, telefone = '5541999990001') => ({ telefone, criadoEm, primeira })

caso('contato novo: só a conversa que começou com mensagem de quem procurou a loja', () => {
  const conversas = [
    conversa('2026-12-01T14:00:00.120+00:00', 'entrada'),                     // cliente escreveu primeiro
    conversa('2026-12-01T15:00:00+00:00', 'saida', '5541999990002'),          // aviso de OS ou loja escreveu primeiro
    conversa('2026-12-01T16:00:00+00:00', null, '5541999990003'),             // conversa sem nenhuma mensagem
    conversa('2026-11-30T09:00:00+00:00', 'entrada', '5541999990004'),
  ]
  assert.deepEqual(contatosNovos(conversas, JS), [2, 0, 0, 0, 0])
  // Quem só respondeu a um aviso não procurou a loja: a primeira mensagem continua sendo a de saída
  assert.deepEqual(contatosNovos([conversa('2026-12-01T15:00:00+00:00', 'saida')], JS), [0, 0, 0, 0, 0])
  assert.deepEqual(contatosNovos([], JS), [0, 0, 0, 0, 0])
})

caso('contato novo: o WhatsApp do responsável fica de fora, com ou sem 55 e nono dígito', () => {
  const dele = (telefone) => contatosNovos([conversa('2026-12-01T14:00:00+00:00', 'entrada', telefone)], JS, ['41 98765-4321'])[0]
  assert.equal(dele('5541987654321'), 0)
  assert.equal(dele('554187654321'), 0)              // o provedor às vezes entrega sem o nono dígito
  assert.equal(dele('41987654321'), 0)
  assert.equal(dele('5541987654322'), 1)             // outro número
  assert.equal(dele('5511987654321'), 1)             // mesmo número em outro DDD
  // Responsável cadastrado com 55, ou não cadastrado
  assert.equal(contatosNovos([conversa('2026-12-01T14:00:00+00:00', 'entrada', '554187654321')], JS, ['5541987654321'])[0], 0)
  assert.equal(contatosNovos([conversa('2026-12-01T14:00:00+00:00', 'entrada', '5541987654321')], JS, [''])[0], 1)
  assert.equal(contatosNovos([conversa('2026-12-01T14:00:00+00:00', 'entrada', null)], JS, ['41 98765-4321'])[0], 1)
})

caso('contato novo: cada conversa cai na janela em que foi criada', () => {
  const em = (segundos, fracao = '') => conversa(new Date(segundos * 1000).toISOString().replace('.000Z', fracao + 'Z'), 'entrada')
  const conversas = [
    em(JS[0].desde),                 // primeiro segundo da janela mais recente
    em(JS[1].ate, '.730'),           // último segundo da anterior, com fração: ainda é dela
    em(JS[1].desde),
    em(JS[4].desde),
    em(JS[4].desde - 1),             // antes da janela mais antiga: não entra em nenhuma
    conversa('data ruim', 'entrada'),
  ]
  assert.deepEqual(contatosNovos(conversas, JS), [1, 2, 0, 0, 1])
})

// ---------- o painel inteiro ----------

const dia = (d, numeros, seguidores = null) => ({ dia: d, seguidores, numeros })
const tipos = (story, reel, post, carrossel = 0) => ({ STORY: story, REEL: reel, POST: post, CAROUSEL_CONTAINER: carrossel })
const DIAS = [
  dia('2026-12-02', { reach: 18, profile_links_taps: 1, profile_views: 0, follower_count: 0, reach_por_tipo: tipos(7, 11, 1) }, 586),
  dia('2026-12-01', { reach: 96, profile_links_taps: 0, profile_views: 4, follower_count: 1, reach_por_tipo: tipos(15, 92, 2, 3) }, 585),
  dia('2026-11-30', { reach: 26, profile_links_taps: 2, profile_views: 7, follower_count: 0, reach_por_tipo: tipos(21, 1, 5, 4) }),
  dia('2026-11-29', { reach: 5, profile_links_taps: 0, profile_views: 3, follower_count: 0, reach_por_tipo: tipos(2, 0, 1, 2) }),
  dia('2026-11-28', { reach: 21, profile_links_taps: 0, profile_views: 0, follower_count: 0, reach_por_tipo: tipos(17, 1, 1, 2) }),
  dia('2026-11-27', { reach: 30, profile_links_taps: 0, profile_views: 0, follower_count: 0, reach_por_tipo: tipos(21, 0, 9, 7) }),
  dia('2026-11-26', { reach: 151, profile_links_taps: 0, profile_views: 9, follower_count: 2, reach_por_tipo: tipos(18, 124, 30, 27) }),
  // janela anterior: só 2 dos 7 dias gravados
  dia('2026-11-25', { reach: 0, profile_links_taps: 0, reach_por_tipo: {} }),
  dia('2026-11-24', { reach: 4, profile_links_taps: 0, reach_por_tipo: tipos(4, 0, 0) }),
]
const story = (id, quando, numeros, extra = {}) => ({
  ig_media_id: id, produto: 'STORY', publicado_em: quando, link: null, fila_id: 'f-' + id, titulo: 'OS ' + id,
  dados: { servicos: [{ nome: 'tela LCD sem aro', preco: 180 }] }, numeros, poucos_espectadores: false, ...extra,
})
const MIDIAS = [
  story('1', '2026-12-01T21:00:00+0000', { reach: 11, views: 11, tap_forward: 9, swipe_forward: 1, profile_visits: 0, replies: 0 }),
  story('2', '2026-11-30T21:00:10+0000', { reach: 14, views: 20, tap_forward: 12, tap_exit: 3, swipe_forward: 1, profile_visits: 2, replies: 1 }),
  story('3', '2026-12-01T23:30:00+0000', { reach: 10, views: 15, tap_forward: 10, tap_exit: 2, swipe_forward: 1, profile_visits: 0, replies: 0 },
    { dados: { servicos: [{ nome: 'bateria', preco: 150 }] } }),
  story('4', '2026-12-02T10:30:00+0000', {}, { poucos_espectadores: true }),
  story('5', '2026-12-01T14:16:00+0000', { reach: 15, views: 22, tap_forward: 14, tap_exit: 2, swipe_forward: 2, tap_back: 1, profile_visits: 0, replies: 0 },
    { fila_id: null, titulo: null, dados: null }),
  { ig_media_id: 'R', produto: 'REELS', publicado_em: '2026-12-01T15:19:00+0000', link: 'https://ig/r', fila_id: null, titulo: null, dados: null, poucos_espectadores: false,
    numeros: { reach: 101, views: 150, likes: 11, comments: 2, saved: 0, shares: 1, ig_reels_avg_watch_time: 6328 } },
  { ig_media_id: 'P', produto: 'FEED', publicado_em: '2026-11-26T14:04:00+0000', link: 'https://ig/p', fila_id: null, titulo: null, dados: null, poucos_espectadores: false,
    numeros: { reach: 20, views: 39 } },
]
const entrada = (extra = {}) => ({
  agora: AGORA, horarios: HORARIOS, dias: DIAS, midias: MIDIAS,
  os: [38, 37, 24, 37, 22], contatos: [12, 9, null, null, null],
  alcance: [{ total: 250, naoSeguidores: 150 }, null, null, null, null],
  cidades: { 'Colombo, Paraná': 300, 'Curitiba, Paraná': 120, 'Pinhais, Paraná': 20, 'São Paulo, São Paulo (state)': 3 },
  coletadoEm: '2026-12-02T14:50:00Z', ...extra,
})

caso('topo: quatro números dos últimos 7 dias contra a média das semanas anteriores', () => {
  const r = montarResultados(entrada())
  assert.deepEqual(r.topo.os, { atual: 38, media: 30 })
  assert.deepEqual(r.topo.contatos, { atual: 12, media: 9 })
  // Alcance: o número da Meta para a semana (contas únicas), com a parcela de não seguidores
  assert.equal(r.topo.alcance.atual, 250)
  assert.equal(r.topo.alcance.naoSeguidoresPct, 60)
  assert.equal(r.topo.alcance.somaDosDias, false)
  // Toques no link: soma dos dias gravados; a janela anterior está incompleta e não entra na média
  assert.deepEqual(r.topo.toques, { atual: 3, media: null })
})

caso('sem o número semanal da Meta, o alcance cai para a soma dos dias e avisa', () => {
  const r = montarResultados(entrada({ alcance: [null, null, null, null, null] }))
  assert.equal(r.topo.alcance.atual, 18 + 96 + 26 + 5 + 21 + 30 + 151)
  assert.equal(r.topo.alcance.somaDosDias, true)
  assert.equal(r.topo.alcance.naoSeguidoresPct, null)
})

caso('seguidores: série só dos dias fotografados, saldo quando há fotografia de 7 dias atrás', () => {
  const r = montarResultados(entrada())
  assert.deepEqual(r.seguidores.serie, [{ dia: '2026-12-01', total: 585 }, { dia: '2026-12-02', total: 586 }])
  assert.equal(r.seguidores.atual, 586)
  assert.equal(r.seguidores.saldo7, null)          // não havia fotografia há 7 dias
  assert.equal(r.seguidores.novos7, 3)
  const comFoto = montarResultados(entrada({ dias: [...DIAS.filter(d => d.dia !== '2026-11-25'), dia('2026-11-25', { reach: 0 }, 580)] }))
  assert.equal(comFoto.seguidores.saldo7, 6)
})

caso('alcance por tipo de conteúdo, semana a semana, da mais antiga para a mais nova', () => {
  const r = montarResultados(entrada())
  assert.equal(r.semanas.length, 5)
  const ultima = r.semanas[4]
  assert.equal(ultima.inicio, '2026-11-26')
  assert.equal(ultima.story, 7 + 15 + 21 + 2 + 17 + 21 + 18)
  assert.equal(ultima.reels, 11 + 92 + 1 + 0 + 1 + 0 + 124)
  assert.equal(ultima.posts, 1 + 5 + 9 + 3 + 3 + 16 + 57)   // posts e carrosséis juntos
  assert.equal(ultima.dias, 7)
  assert.equal(r.semanas[3].dias, 2)
  assert.equal(r.semanas[0].dias, 0)
})

caso('stories por horário: mediana do alcance, saídas somadas antes de dividir, aviso de poucos dados', () => {
  const r = montarResultados(entrada())
  const h18 = r.horarios.find(h => h.horario === '18:00')
  assert.equal(h18.n, 2)
  assert.equal(h18.alcanceMediano, 12.5)
  assert.equal(h18.saidas, 0 + 1 + 3 + 1)          // saiu + pulou para o próximo perfil
  assert.equal(h18.views, 31)
  assert.equal(h18.poucos, true)
  assert.ok(MIN_PARA_COMPARAR > 2)
  // Story com menos de 5 espectadores conta no grupo e puxa a mediana para "<5"
  const h730 = r.horarios.find(h => h.horario === '07:30')
  assert.equal(h730.n, 1)
  assert.equal(h730.abaixoDe5, true)
  assert.equal(h730.alcanceMediano, null)
  assert.equal(r.horarios.find(h => h.horario === '12:00').n, 0)
  // Os quatro horários aparecem sempre, na ordem da grade, e o que saiu por fora vem no fim
  assert.deepEqual(r.horarios.map(h => h.horario), ['07:30', '12:00', '18:00', '20:30', 'fora'])
  assert.equal(r.horarios[4].n, 1)
})

caso('stories por serviço: só os da fila, do grupo maior para o menor', () => {
  const r = montarResultados(entrada())
  assert.deepEqual(r.servicos.map(s => [s.servico, s.n]), [['tela LCD sem aro', 3], ['bateria', 1]])
  assert.equal(r.servicos[0].visitas, 2)
  assert.equal(r.servicos[0].alcanceMediano, 11)     // 11, 14 e um "<5" (vale 4 na conta)
})

caso('Reels e últimos stories, do mais novo para o mais velho', () => {
  const r = montarResultados(entrada())
  assert.equal(r.reels.length, 1)
  assert.deepEqual(r.reels[0], { publicadoEm: '2026-12-01T15:19:00+0000', link: 'https://ig/r', alcance: 101, views: 150, tempoMedioS: 6.3, compartilhamentos: 1, salvos: 0, curtidas: 11, comentarios: 2 })
  assert.deepEqual(r.stories.map(s => s.titulo), ['OS 4', 'OS 3', 'OS 1', null, 'OS 2'])
  const s2 = r.stories[4]
  assert.deepEqual([s2.alcance, s2.views, s2.saidas, s2.avancou, s2.visitas, s2.respostas, s2.poucos], [14, 20, 4, 12, 2, 1, false])
  assert.equal(r.stories[0].poucos, true)
  assert.equal(r.stories[0].alcance, null)
})

caso('cidades: Colombo, a região e o resto', () => {
  const r = montarResultados(entrada())
  assert.equal(r.cidades.colombo, 300)
  assert.equal(r.cidades.regiao, 140)               // Curitiba e Pinhais
  assert.equal(r.cidades.total, 586)
  assert.deepEqual(r.cidades.lista[0], { cidade: 'Colombo', n: 300 })
  assert.equal(montarResultados(entrada({ cidades: null })).cidades, null)
})

caso('banco ainda vazio: o painel monta sem quebrar', () => {
  const r = montarResultados(entrada({ dias: [], midias: [], os: [0, 0, 0, 0, 0], contatos: [null, null, null, null, null], alcance: [null, null, null, null, null], cidades: null, coletadoEm: null }))
  assert.equal(r.topo.alcance.atual, null)
  assert.equal(r.seguidores.atual, null)
  assert.deepEqual(r.seguidores.serie, [])
  assert.equal(r.stories.length, 0)
  assert.equal(r.horarios.length, 4)
})

console.log(`\n${feitos} conferências passaram.`)
