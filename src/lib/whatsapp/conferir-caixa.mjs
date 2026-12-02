// Conferência dos filtros da caixa de entrada do WhatsApp.
// Rodar: node --no-warnings src/lib/whatsapp/conferir-caixa.mjs   (o Node 24 carrega o TypeScript direto)
import assert from 'node:assert/strict'
import { FILTROS_DA_CAIXA, rotuloDoFiltro, noFiltro, textoDeListaVazia } from './caixa.ts'

let casos = 0
const igual = (a, b, nota) => { assert.deepEqual(a, b, nota); casos++ }

// Os três de sempre, na mesma ordem, e o novo por último
igual(FILTROS_DA_CAIXA, ['todas', 'humano', 'bot', 'resolvida'])
igual(FILTROS_DA_CAIXA.map(rotuloDoFiltro), ['Todas', 'Humano', 'Bot', 'Resolvidas'])

// "Todas" continua sendo a fila de atendimento: tudo menos o que está resolvido
igual(noFiltro('bot', 'todas'), true)
igual(noFiltro('humano', 'todas'), true)
igual(noFiltro('resolvida', 'todas'), false, 'aviso automático e conversa encerrada não entram na fila')

igual(noFiltro('humano', 'humano'), true)
igual(noFiltro('bot', 'humano'), false)
igual(noFiltro('resolvida', 'humano'), false)
igual(noFiltro('bot', 'bot'), true)
igual(noFiltro('humano', 'bot'), false)
igual(noFiltro('resolvida', 'bot'), false)

// "Resolvidas": onde aparecem os avisos automáticos de OS (a conversa deles nasce resolvida)
igual(noFiltro('resolvida', 'resolvida'), true)
igual(noFiltro('bot', 'resolvida'), false)
igual(noFiltro('humano', 'resolvida'), false)

// Lista de 50 conversas com as três situações: cada filtro pega as suas e nenhuma some de todos
const lista = ['bot', 'resolvida', 'humano', 'resolvida', 'bot']
igual(lista.filter((s) => noFiltro(s, 'todas')).length, 3)
igual(lista.filter((s) => noFiltro(s, 'resolvida')).length, 2)
igual(lista.filter((s) => noFiltro(s, 'todas') || noFiltro(s, 'resolvida')).length, lista.length, 'toda conversa aparece em algum filtro')

// Lista vazia: em "Resolvidas" o texto diz que só as mais recentes são carregadas
igual(textoDeListaVazia('todas'), 'Nenhuma conversa')
igual(textoDeListaVazia('humano'), 'Nenhuma conversa')
igual(textoDeListaVazia('resolvida'), 'Nenhuma conversa resolvida entre as mais recentes')

console.log(`caixa: ${casos} casos ok`)
