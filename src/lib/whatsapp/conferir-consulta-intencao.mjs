// Conferência das regras de consulta ao responsável: o que fazer com a mensagem dele quando há consulta pendente.
// Rodar: node --no-warnings src/lib/whatsapp/conferir-consulta-intencao.mjs   (o Node 24 carrega o TypeScript direto)
import assert from 'node:assert/strict'
import {
  MARCA_RESOLVIDA_POR_FORA, alvoSemCitacao, lerInterpretacao, decidirAcao, pedidoDeInterpretacao, textoDaLista, textoDaConfirmacao,
} from './consultaIntencao.ts'

let casos = 0
const igual = (a, b, nota) => { assert.deepEqual(a, b, nota); casos++ }

// ── Leitura do que a IA devolveu ──
igual(lerInterpretacao('{"intencao":"resolvido","consultas":[1,2]}', 2), { intencao: 'resolvido', consultas: [0, 1] })
igual(lerInterpretacao('Claro:\n```json\n{"intencao":"resposta","consultas":[2]}\n```', 2), { intencao: 'resposta', consultas: [1] }, 'JSON no meio de texto')
igual(lerInterpretacao('{"intencao":"resolvido","consultas":[2,2,7,0,"1"]}', 2), { intencao: 'resolvido', consultas: [0, 1] }, 'repetidos e fora da lista saem')
igual(lerInterpretacao('{"intencao":"duvida"}', 2), { intencao: 'duvida', consultas: [] }, 'sem lista de consultas')
igual(lerInterpretacao('{"intencao":"apagar","consultas":[1]}', 2), null, 'intenção desconhecida')
igual(lerInterpretacao('não sei', 2), null)
igual(lerInterpretacao('', 2), null)
igual(lerInterpretacao('{"intencao":', 2), null, 'JSON quebrado')
// Com número fixo, a IA fala pelo número da consulta e não pela posição na lista
igual(lerInterpretacao('{"intencao":"resolvido","consultas":[7,5]}', 2, [7, 5]), { intencao: 'resolvido', consultas: [0, 1] })
igual(lerInterpretacao('{"intencao":"resposta","consultas":[5]}', 2, [7, 5]), { intencao: 'resposta', consultas: [1] })
igual(lerInterpretacao('{"intencao":"resposta","consultas":[1,2]}', 2, [7, 5]), { intencao: 'resposta', consultas: [] }, 'posição não vale quando há número fixo')

// ── Para qual consulta vai a resposta sem citação: só a da última mensagem do agente, e só se não houver outra no prazo ──
igual(alvoSemCitacao(0, [true]), 0, 'uma consulta, última mensagem')
igual(alvoSemCitacao(null, [true]), null, 'a última mensagem do agente não era de consulta (aviso de garantia, confirmação)')
igual(alvoSemCitacao(0, [true, false, false]), 0, 'as antigas com prazo vencido não atrapalham')
igual(alvoSemCitacao(0, [true, true]), null, 'duas dentro do prazo: não adivinha')
igual(alvoSemCitacao(1, [false, false]), 1, 'lembrete de prazo vencido foi a última mensagem')
igual(alvoSemCitacao(1, [true, false]), null, 'chegou consulta nova enquanto ele respondia a antiga')

const decidir = o => decidirAcao({ texto: 'pode fazer por 380', citada: null, ultima: null, noPrazo: [true], interpretacao: null, ...o })
const ia = (intencao, consultas = []) => ({ intencao, consultas })
const responder = (indice, texto = 'pode fazer por 380') => ({ tipo: 'responder', indice, texto })
const listar = motivo => ({ tipo: 'listar', motivo })

// ── O caso real de 17/12/2026: resposta a um aviso de garantia foi parar no cliente de outra consulta ──
igual(decidir({ texto: 'Ele já trouxe e já levou, reiniciamos apenas', noPrazo: [false, false], ultima: null, interpretacao: ia('resposta', [1]) }),
  listar('sem_alvo'), 'a IA não escolhe mais o cliente')
igual(decidir({ texto: 'Ele já trouxe e já levou', noPrazo: [false, false], citada: 'outra', ultima: 0, interpretacao: ia('resposta', [0]) }),
  listar('citou_outra'), 'citou mensagem que não é de consulta em aberto: não vai para ninguém')
igual(decidir({ noPrazo: [false], citada: 'outra', ultima: 0, interpretacao: null }), listar('citou_outra'), 'nem com uma consulta só')

// ── Resposta sem citar: vai para a consulta da última mensagem, se for a única no prazo ──
igual(decidir({ ultima: 0, interpretacao: ia('resposta') }), responder(0))
igual(decidir({ ultima: 0, interpretacao: ia('resposta', [0]) }), responder(0), 'IA concorda')
igual(decidir({ ultima: 0, interpretacao: null }), responder(0), 'IA falhou: vale a regra')
igual(decidir({ ultima: 0, noPrazo: [true, false, false], interpretacao: ia('resposta') }), responder(0), 'antigas vencidas não atrapalham')
igual(decidir({ ultima: 0, noPrazo: [true, true], interpretacao: ia('resposta', [0]) }), listar('sem_alvo'), 'duas no prazo: pergunta mesmo com palpite da IA')
igual(decidir({ ultima: null, interpretacao: ia('resposta', [0]) }), listar('sem_alvo'), 'última mensagem não era a consulta')
igual(decidir({ ultima: null, interpretacao: null }), listar('sem_alvo'))
igual(decidir({ ultima: 0, noPrazo: [true, false], interpretacao: ia('resposta', [1]) }), listar('sem_alvo'), 'a IA acha que é de outra: pergunta')
igual(decidir({ ultima: 0, noPrazo: [true, false], interpretacao: ia('resposta', [0, 1]) }), listar('sem_alvo'), 'uma resposta não vale para duas consultas')
igual(decidir({ texto: '2 dias', ultima: 0, noPrazo: [true, false], interpretacao: ia('resposta') }), responder(0, '2 dias'),
  'número no começo não escolhe consulta: quem escolhe é a citação ou o comando .consultaN')

// ── Citou a consulta: vai para ela ──
igual(decidir({ citada: 1, ultima: 0, noPrazo: [true, false], interpretacao: ia('resposta', [0]) }), responder(1), 'a citação vale mais que tudo')
igual(decidir({ citada: 1, noPrazo: [true, true], interpretacao: null }), responder(1))
igual(decidir({ texto: '380', citada: 1, noPrazo: [true, true], interpretacao: ia('duvida') }), responder(1, '380'), 'citou: segue como resposta')

// ── Aviso de que já resolveu por fora: fecha sem mandar nada ao cliente ──
// As duas mensagens reais de 01/12/2026
igual(decidir({ texto: 'Pode ignorar essas duas, já foram respondidas pelo meu pessoal', noPrazo: [false, false], interpretacao: ia('resolvido', [0, 1]) }),
  { tipo: 'resolver', indices: [0, 1] }, 'essas duas')
igual(decidir({ texto: 'Esse já estou falando com ela pelo meu whatsapp', citada: 0, noPrazo: [true, true], interpretacao: ia('resolvido') }),
  { tipo: 'resolver', indices: [0] }, 'citou e a IA não disse qual')
igual(decidir({ texto: 'já resolvi', noPrazo: [false], interpretacao: ia('resolvido') }), { tipo: 'resolver', indices: [0] }, 'uma só')
igual(decidir({ texto: 'já resolvi', noPrazo: [true, true], interpretacao: ia('resolvido') }), listar('sem_alvo'), 'duas e não disse qual: pergunta')
igual(decidir({ texto: 'já resolvi', ultima: 0, noPrazo: [true, false], interpretacao: ia('resolvido') }), { tipo: 'resolver', indices: [0] }, 'a da última mensagem')
igual(decidir({ texto: 'essa e a do Motorola já resolvi', citada: 0, noPrazo: [true, true, true], interpretacao: ia('resolvido', [2]) }),
  { tipo: 'resolver', indices: [0, 2] }, 'citada entra junto das que a IA achou')
igual(decidir({ texto: 'a do Motorola já resolvi', noPrazo: [true, true], interpretacao: ia('resolvido', [1]) }), { tipo: 'resolver', indices: [1] }, 'descreveu')

// ── Dúvida: nunca vai para o cliente sem citação ──
igual(decidir({ texto: 'oi quanto fica a tela do g04', ultima: 0, interpretacao: ia('duvida') }), listar('duvida'), 'ele testando o atendimento')
igual(decidir({ texto: 'Mas o que ele quer saber?', ultima: 0, interpretacao: ia('duvida') }), listar('duvida'), 'pergunta dele ao agente (caso real de 08/12/2026)')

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
const comNumero = pedidoDeInterpretacao(pendentes, 'já falei com ela', 1, [7, 5])
assert.match(comNumero.usuario, /7\) Cliente: Maria/); casos++
assert.match(comNumero.usuario, /5\) Cliente: telefone final 1234/); casos++
assert.match(comNumero.usuario, /citou a consulta 5/); casos++

// ── Textos para o responsável ──
const linhas = ['7) Maria (41) 99999-0000: prazo tela Motorola', '5) (41) 98888-1234: andamento OS 658']
assert.match(textoDaLista(linhas, 'sem_alvo', 7), /^Não mandei nada a nenhum cliente/); casos++
assert.match(textoDaLista(linhas, 'sem_alvo', 7), /2 consultas em aberto:\n7\) Maria/); casos++
assert.match(textoDaLista(linhas, 'sem_alvo', 7), /\.consulta7 /, 'ensina o comando com um número da lista'); casos++
assert.match(textoDaLista(linhas, 'sem_alvo', 7), /\.cancelar/, 'ensina a tirar da lista'); casos++
assert.match(textoDaLista(linhas, 'citou_outra', 7), /citou/); casos++
assert.match(textoDaLista(linhas, 'duvida', 7), /não entendi/i); casos++
assert.match(textoDaLista(linhas.slice(0, 1), 'sem_alvo', 7), /1 consulta em aberto:/); casos++
assert.match(textoDaLista(linhas, 'sem_alvo', null), /citando/, 'sem número fixo, só a citação'); casos++
assert.doesNotMatch(textoDaLista(linhas, 'sem_alvo', null), /\.consulta/); casos++
assert.match(textoDaConfirmacao(linhas), /^✅ Tirei da lista, sem mandar nada aos clientes:\n7\) Maria/); casos++
assert.match(textoDaConfirmacao(linhas.slice(0, 1)), /sem mandar nada ao cliente:/); casos++
assert.equal(MARCA_RESOLVIDA_POR_FORA, '[resolvida por fora]'); casos++

console.log(`consulta ao responsável: ${casos} casos ok`)
