// Conferência do aviso de "pronto para retirada" disparado pelo story da bancada. Banco e WhatsApp de mentira.
// Rodar: node --no-warnings src/lib/whatsapp/conferir-aviso-do-story.mjs
import assert from 'node:assert/strict'
import {
  horaDeAvisar, decidirAvisoDoStory, desdeQuando, avisarStoriesProntos, AVISOS_POR_TOQUE, DIAS_MAX_DA_OS, JANELA_DE_STORIES_H,
} from './avisoDoStory.ts'
import { lerConfigAvisos } from './avisos.ts'

let feitos = 0
const caso = async (nome, fn) => { await fn(); feitos++; console.log('ok  ' + nome) }
const AGORA = new Date('2026-12-02T18:00:00Z')            // quarta, 15h em Brasília
const HORA = 3_600_000, DIA = 24 * HORA
const antes = (ms) => new Date(AGORA.getTime() - ms).toISOString()
const os = (numero, extra = {}) => ({
  id: 'os-' + numero, numero, status: 'aguardando_diagnostico', created_at: antes(2 * DIA), deleted_at: null, wa_avisos: null, ...extra,
})

await caso('só avisa em horário de gente: das 8h às 20h de Brasília', () => {
  assert.equal(horaDeAvisar(new Date('2026-12-02T11:00:00Z')), true)      // 8h00
  assert.equal(horaDeAvisar(new Date('2026-12-02T10:59:00Z')), false)     // 7h59
  assert.equal(horaDeAvisar(new Date('2026-12-02T22:59:00Z')), true)      // 19h59
  assert.equal(horaDeAvisar(new Date('2026-12-02T23:00:00Z')), false)     // 20h00
  assert.equal(horaDeAvisar(new Date('2026-12-03T02:30:00Z')), false)     // 23h30 do dia anterior
})

await caso('avisa a OS em andamento que ainda não recebeu o aviso de pronta', () => {
  for (const status of ['aberta', 'aguardando_diagnostico', 'em_orcamento', 'aguardando_peca', 'em_reparo', 'em_andamento']) {
    assert.equal(decidirAvisoDoStory(os(1, { status }), AGORA), 'avisar', status)
  }
  // Tentativa anterior que falhou não conta como aviso dado
  assert.equal(decidirAvisoDoStory(os(1, { wa_avisos: { pronta: 'erro:2026-12-01T12:00:00Z' } }), AGORA), 'avisar')
  // Aviso de entrada não impede o de pronta
  assert.equal(decidirAvisoDoStory(os(1, { wa_avisos: { entrada: antes(DIA) } }), AGORA), 'avisar')
})

await caso('nunca avisa duas vezes: story refeito ou republicado não gera aviso novo', () => {
  assert.equal(decidirAvisoDoStory(os(1, { wa_avisos: { pronta: antes(5 * DIA) } }), AGORA), 'ja_avisado')
  // Mesmo que a OS tenha voltado para reparo depois do aviso
  assert.equal(decidirAvisoDoStory(os(1, { status: 'em_reparo', wa_avisos: { pronta: antes(20 * DIA) } }), AGORA), 'ja_avisado')
})

await caso('não mexe em OS pronta, entregue, cancelada, apagada, antiga ou de status desconhecido', () => {
  assert.equal(decidirAvisoDoStory(os(1, { status: 'pronta' }), AGORA), 'fora_de_andamento')
  assert.equal(decidirAvisoDoStory(os(1, { status: 'entregue' }), AGORA), 'fora_de_andamento')
  assert.equal(decidirAvisoDoStory(os(1, { status: 'cancelada' }), AGORA), 'fora_de_andamento')
  assert.equal(decidirAvisoDoStory(os(1, { status: 'status_novo' }), AGORA), 'fora_de_andamento')
  assert.equal(decidirAvisoDoStory(os(1, { deleted_at: antes(HORA) }), AGORA), 'os_apagada')
  // Número digitado errado costuma cair numa OS velha
  assert.equal(decidirAvisoDoStory(os(1, { created_at: antes((DIAS_MAX_DA_OS + 1) * DIA) }), AGORA), 'os_antiga')
  assert.equal(decidirAvisoDoStory(os(1, { created_at: antes((DIAS_MAX_DA_OS - 1) * DIA) }), AGORA), 'avisar')
})

await caso('só olha stories criados depois de o aviso ser ligado, e no máximo dos últimos 3 dias', () => {
  assert.equal(desdeQuando(null, AGORA), null)
  assert.equal(desdeQuando('data ruim', AGORA), null)
  assert.equal(desdeQuando(antes(2 * HORA), AGORA), antes(2 * HORA))
  assert.equal(desdeQuando(antes(30 * DIA), AGORA), antes(JANELA_DE_STORIES_H * HORA))
})

await caso('configuração: o aviso pelo story nasce desligado e guarda desde quando foi ligado', () => {
  assert.equal(lerConfigAvisos(null).story_pronta, false)
  assert.equal(lerConfigAvisos({ pronta: true }).story_pronta, false)
  assert.equal(lerConfigAvisos({ story_pronta: true }).story_pronta_desde, null)
  const c = lerConfigAvisos({ story_pronta: true, story_pronta_desde: '2026-12-02T12:00:00.000Z' })
  assert.deepEqual([c.story_pronta, c.story_pronta_desde], [true, '2026-12-02T12:00:00.000Z'])
  assert.equal(lerConfigAvisos({ story_pronta: true, story_pronta_desde: 'ontem' }).story_pronta_desde, null)
})

// ---------- a rotina inteira, com banco e WhatsApp de mentira ----------

function mundo({ lojas = [{ filialId: 'F', ligado: true, desde: antes(DIA) }], stories = {}, ordens = [], envio = () => 'enviado', perdeACorrida = false } = {}) {
  const banco = new Map(ordens.map((o) => [o.id, { ...o }]))
  const enviados = [], consultas = []
  const deps = {
    lojas: async () => lojas,
    numerosDosStories: async (filialId, desde) => { consultas.push({ filialId, desde }); return stories[filialId] ?? [] },
    ordens: async (_filialId, numeros) => [...banco.values()].filter((o) => numeros.includes(o.numero)).map((o) => ({ ...o })),
    // em andamento -> pronta, atômico: só leva quem encontra a OS como leu
    marcarPronta: async (lida) => {
      const o = banco.get(lida.id)
      if (perdeACorrida || !o || o.status !== lida.status) return false
      o.status = 'pronta'
      return true
    },
    avisar: async (osId) => {
      const r = envio(osId)
      enviados.push(osId)
      if (r === 'enviado') { const o = banco.get(osId); o.wa_avisos = { ...(o.wa_avisos ?? {}), pronta: AGORA.toISOString() } }
      return r
    },
  }
  return { deps, banco, enviados, consultas }
}

await caso('story novo: a OS vira "pronta" e o cliente é avisado uma vez', async () => {
  const m = mundo({ stories: { F: [672] }, ordens: [os(672)] })
  const r = await avisarStoriesProntos(m.deps, AGORA)
  assert.deepEqual(m.enviados, ['os-672'])
  assert.equal(m.banco.get('os-672').status, 'pronta')
  assert.deepEqual([r.avisados, r.semEnvio], [1, 0])
  // O relógio toca de novo 5 minutos depois: nada acontece
  const r2 = await avisarStoriesProntos(m.deps, new Date(AGORA.getTime() + 300_000))
  assert.deepEqual(m.enviados, ['os-672'])
  assert.equal(r2.avisados, 0)
})

await caso('story refeito de OS já avisada (mesmo de volta em reparo) não avisa nem muda o status', async () => {
  const m = mundo({ stories: { F: [660, 660] }, ordens: [os(660, { status: 'em_reparo', wa_avisos: { pronta: antes(3 * DIA) } })] })
  const r = await avisarStoriesProntos(m.deps, AGORA)
  assert.deepEqual(m.enviados, [])
  assert.equal(m.banco.get('os-660').status, 'em_reparo')
  assert.equal(r.avisados, 0)
})

await caso('dois stories da mesma OS no mesmo toque geram um aviso só', async () => {
  const m = mundo({ stories: { F: [672, 672] }, ordens: [os(672)] })
  await avisarStoriesProntos(m.deps, AGORA)
  assert.deepEqual(m.enviados, ['os-672'])
})

await caso('aviso desligado, loja sem data de ligação ou fora de hora: não consulta nem envia', async () => {
  for (const loja of [{ filialId: 'F', ligado: false, desde: antes(DIA) }, { filialId: 'F', ligado: true, desde: null }]) {
    const m = mundo({ lojas: [loja], stories: { F: [672] }, ordens: [os(672)] })
    await avisarStoriesProntos(m.deps, AGORA)
    assert.deepEqual([m.enviados.length, m.consultas.length, m.banco.get('os-672').status], [0, 0, 'aguardando_diagnostico'])
  }
  const noite = mundo({ stories: { F: [672] }, ordens: [os(672)] })
  const r = await avisarStoriesProntos(noite.deps, new Date('2026-12-03T01:00:00Z'))     // 22h
  assert.deepEqual([noite.enviados.length, noite.consultas.length, r.foraDeHora], [0, 0, true])
})

await caso('a consulta de stories respeita a data em que o aviso foi ligado', async () => {
  const m = mundo({ lojas: [{ filialId: 'F', ligado: true, desde: antes(2 * HORA) }] })
  await avisarStoriesProntos(m.deps, AGORA)
  assert.deepEqual(m.consultas, [{ filialId: 'F', desde: antes(2 * HORA) }])
})

await caso('quem perde a corrida pela OS não envia', async () => {
  const m = mundo({ stories: { F: [672] }, ordens: [os(672)], perdeACorrida: true })
  const r = await avisarStoriesProntos(m.deps, AGORA)
  assert.deepEqual([m.enviados.length, r.avisados], [0, 0])
})

await caso('cliente sem telefone ou envio recusado: a OS fica pronta, conta como sem envio e não se repete', async () => {
  for (const resultado of ['sem_telefone', 'falhou', 'sem_whatsapp']) {
    const m = mundo({ stories: { F: [672] }, ordens: [os(672)], envio: () => resultado })
    const r = await avisarStoriesProntos(m.deps, AGORA)
    assert.deepEqual([r.avisados, r.semEnvio, m.banco.get('os-672').status], [0, 1, 'pronta'], resultado)
    await avisarStoriesProntos(m.deps, AGORA)
    assert.equal(m.enviados.length, 1, resultado)
  }
})

await caso('story sem OS correspondente, e erro numa OS, não derrubam as outras', async () => {
  const m = mundo({ stories: { F: [999, 671, 672] }, ordens: [os(671), os(672)], envio: (id) => { if (id === 'os-671') throw new Error('provedor fora do ar'); return 'enviado' } })
  const r = await avisarStoriesProntos(m.deps, AGORA)
  assert.equal(m.banco.get('os-672').wa_avisos.pronta, AGORA.toISOString())
  assert.deepEqual([r.avisados, r.semEnvio], [1, 1])
})

await caso('no máximo alguns avisos por toque; o resto sai no toque seguinte', async () => {
  const numeros = Array.from({ length: AVISOS_POR_TOQUE + 2 }, (_, i) => 700 + i)
  const m = mundo({ stories: { F: numeros }, ordens: numeros.map((n) => os(n)) })
  const r = await avisarStoriesProntos(m.deps, AGORA)
  assert.equal(r.avisados, AVISOS_POR_TOQUE)
  const r2 = await avisarStoriesProntos(m.deps, AGORA)
  assert.equal(r2.avisados, 2)
  assert.equal(m.enviados.length, AVISOS_POR_TOQUE + 2)
})

await caso('cada loja só recebe aviso das próprias OS', async () => {
  const m = mundo({
    lojas: [{ filialId: 'F', ligado: true, desde: antes(DIA) }, { filialId: 'G', ligado: false, desde: null }],
    stories: { F: [672], G: [672] }, ordens: [os(672)],
  })
  await avisarStoriesProntos(m.deps, AGORA)
  assert.deepEqual(m.consultas.map((c) => c.filialId), ['F'])
})

console.log(`\n${feitos} conferências passaram.`)
