// Conferência das regras de consulta ao responsável: o que fazer com a mensagem dele quando há consulta pendente.
// Rodar: node --no-warnings src/lib/whatsapp/conferir-consulta-intencao.mjs   (o Node 24 carrega o TypeScript direto)
import assert from 'node:assert/strict'
import {
  MARCA_RESOLVIDA_POR_FORA, numeroNoComeco, lerInterpretacao, decidirAcao, pedidoDeInterpretacao, textoDaLista, textoDaConfirmacao,
} from './consultaIntencao.ts'

let casos = 0
const igual = (a, b, nota) => { assert.deepEqual(a, b, nota); casos++ }

// ── Número no começo escolhe a consulta da lista ──
igual(numeroNoComeco('2 pode fazer por 380', 2), { indice: 1, resto: 'pode fazer por 380' })
igual(numeroNoComeco('1) já falei com ela', 3), { indice: 0, resto: 'já falei com ela' })
igual(numeroNoComeco('380 reais', 2), null, 'valor não é número de consulta')
igual(numeroNoComeco('5 dias', 2), null, 'fora da lista')
igual(numeroNoComeco('pode fazer', 2), null)
igual(numeroNoComeco('2', 2), null, 'só o número, sem texto')

// ── Leitura do que a IA devolveu ──
igual(lerInterpretacao('{"intencao":"resolvido","consultas":[1,2]}', 2), { intencao: 'resolvido', consultas: [0, 1] })
igual(lerInterpretacao('Claro:\n```json\n{"intencao":"resposta","consultas":[2]}\n```', 2), { intencao: 'resposta', consultas: [1] }, 'JSON no meio de texto')
igual(lerInterpretacao('{"intencao":"resolvido","consultas":[2,2,7,0,"1"]}', 2), { intencao: 'resolvido', consultas: [0, 1] }, 'repetidos e fora da lista saem')
igual(lerInterpretacao('{"intencao":"duvida"}', 2), { intencao: 'duvida', consultas: [] }, 'sem lista de consultas')
igual(lerInterpretacao('{"intencao":"apagar","consultas":[1]}', 2), null, 'intenção desconhecida')
igual(lerInterpretacao('não sei', 2), null)
igual(lerInterpretacao('', 2), null)
igual(lerInterpretacao('{"intencao":', 2), null, 'JSON quebrado')

// ── Sem a IA (falhou ou sem chave): vale o comportamento de antes ──
const semIA = (total, texto, citada = null) => decidirAcao({ total, texto, citada, interpretacao: null })
igual(semIA(1, 'pode fazer por 380'), { tipo: 'responder', indice: 0, texto: 'pode fazer por 380' }, 'uma só: é dela')
igual(semIA(2, 'pode fazer por 380', 1), { tipo: 'responder', indice: 1, texto: 'pode fazer por 380' }, 'citou')
igual(semIA(2, '2 pode fazer por 380'), { tipo: 'responder', indice: 1, texto: 'pode fazer por 380' }, 'número no começo')
igual(semIA(2, 'pode fazer por 380'), { tipo: 'listar' }, 'duas e não disse qual')
igual(semIA(1, '2 dias'), { tipo: 'responder', indice: 0, texto: '2 dias' }, 'com uma só o número não escolhe nada')

// ── Aviso de que já resolveu por fora: fecha sem mandar nada ao cliente ──
const ia = (total, texto, intencao, consultas, citada = null) => decidirAcao({ total, texto, citada, interpretacao: { intencao, consultas } })
// As duas mensagens reais de 01/12/2026
igual(ia(2, 'Pode ignorar essas duas, já foram respondidas pelo meu pessoal, pode tirar da lista de pendências', 'resolvido', [0, 1]),
  { tipo: 'resolver', indices: [0, 1] }, 'essas duas')
igual(ia(2, 'Esse já estou falando com ela pelo meu whatsapp', 'resolvido', [], 0), { tipo: 'resolver', indices: [0] }, 'citou e a IA não disse qual')
igual(ia(1, 'já resolvi', 'resolvido', []), { tipo: 'resolver', indices: [0] }, 'uma só')
igual(ia(2, 'já resolvi', 'resolvido', []), { tipo: 'listar' }, 'duas e não disse qual: pergunta')
igual(ia(3, '2 já falei com ele', 'resolvido', []), { tipo: 'resolver', indices: [1] }, 'número no começo')
igual(ia(3, 'essa e a do Motorola já resolvi', 'resolvido', [2], 0), { tipo: 'resolver', indices: [0, 2] }, 'citada entra junto das que a IA achou')
igual(ia(2, 'a do Motorola já resolvi', 'resolvido', [1]), { tipo: 'resolver', indices: [1] }, 'descreveu')

// ── Resposta para repassar ──
igual(ia(1, 'pode fazer por 380', 'resposta', [0]), { tipo: 'responder', indice: 0, texto: 'pode fazer por 380' })
igual(ia(1, 'pode fazer por 380', 'resposta', []), { tipo: 'responder', indice: 0, texto: 'pode fazer por 380' })
igual(ia(2, 'fica pronto amanhã', 'resposta', [0], 1), { tipo: 'responder', indice: 1, texto: 'fica pronto amanhã' }, 'a citação vale mais que o palpite da IA')
igual(ia(2, '2 pode fazer por 380', 'resposta', [1]), { tipo: 'responder', indice: 1, texto: 'pode fazer por 380' }, 'número e IA concordam')
igual(ia(2, '2 pode fazer por 380', 'resposta', []), { tipo: 'responder', indice: 1, texto: 'pode fazer por 380' }, 'número, IA sem palpite')
igual(ia(2, '2 dias', 'resposta', [0]), { tipo: 'listar' }, '"2 dias" era prazo da consulta 1, não a consulta 2: pergunta')
igual(ia(2, 'a da OS 658 fica pronta amanhã', 'resposta', [1]), { tipo: 'responder', indice: 1, texto: 'a da OS 658 fica pronta amanhã' }, 'descreveu')
igual(ia(2, 'pode fazer por 380', 'resposta', []), { tipo: 'listar' }, 'duas e ninguém sabe qual')
igual(ia(3, 'pode fazer por 380', 'resposta', [0, 2]), { tipo: 'listar' }, 'uma resposta não vale para duas consultas')

// ── Dúvida: pergunta, a não ser que ele tenha apontado a consulta do jeito combinado ──
igual(ia(1, 'oi quanto fica a tela do g04', 'duvida', []), { tipo: 'listar' }, 'ele testando o atendimento não vai para o cliente')
igual(ia(2, 'hmm', 'duvida', []), { tipo: 'listar' })
igual(ia(2, '380', 'duvida', [], 1), { tipo: 'responder', indice: 1, texto: '380' }, 'citou: segue como resposta')
igual(ia(2, '1 380', 'duvida', []), { tipo: 'responder', indice: 0, texto: '380' }, 'número no começo: segue como resposta')

// ── Pedido à IA: leva as consultas numeradas, a citação e a mensagem ──
const pendentes = [
  { cliente: 'Maria', assunto: 'prazo tela Motorola', pergunta: 'Qual o prazo da tela do Moto G54?' },
  { cliente: 'telefone final 1234', assunto: 'andamento OS 658', pergunta: 'A OS 658 já está pronta?' },
]
const pedido = pedidoDeInterpretacao(pendentes, 'já falei com ela', 0)
assert.match(pedido.usuario, /1\) Cliente: Maria/); casos++
assert.match(pedido.usuario, /2\) Cliente: telefone final 1234/); casos++
assert.match(pedido.usuario, /andamento OS 658/); casos++
assert.match(pedido.usuario, /citou a consulta 1/); casos++
assert.match(pedido.usuario, /já falei com ela/); casos++
assert.match(pedidoDeInterpretacao(pendentes, 'ok', null).usuario, /não citou nenhuma/); casos++
assert.match(pedido.sistema, /"intencao"/); casos++
assert.match(pedido.sistema, /resolvido/); casos++

// ── Textos para o responsável ──
const linhas = ['1) Maria (41) 99999-0000: prazo tela Motorola', '2) (41) 98888-1234: andamento OS 658']
assert.match(textoDaLista(linhas), /^Tenho 2 consultas aguardando:\n1\) Maria/); casos++
assert.match(textoDaLista(linhas), /já resolvi/i, 'a lista ensina a avisar que resolveu'); casos++
assert.match(textoDaLista(linhas.slice(0, 1)), /^Tenho 1 consulta aguardando:/); casos++
assert.match(textoDaConfirmacao(linhas), /^✅ Tirei da lista, sem mandar nada aos clientes:\n1\) Maria/); casos++
assert.match(textoDaConfirmacao(linhas.slice(0, 1)), /sem mandar nada ao cliente:/); casos++
assert.equal(MARCA_RESOLVIDA_POR_FORA, '[resolvida por fora]'); casos++

console.log(`consulta ao responsável: ${casos} casos ok`)
