// Conferência do filtro de encerramento: quando o agente deve ficar calado.
// Rodar: node --no-warnings src/lib/whatsapp/conferir-encerramento.mjs   (o Node 24 carrega o TypeScript direto)
import assert from 'node:assert/strict'
import { ehSoConfirmacao, deveCalar, MARCA_SILENCIO, pediuSilencio } from './encerramento.ts'

let casos = 0

// Só confirmação, agradecimento ou despedida: não pede resposta
for (const t of ['Tabom', 'Intao', 'Tabom intao', 'ok', 'Ok!', 'OK.', 'tá bom', 'Tá bom então', 'ta bom, obrigado', 'blz', 'beleza',
  'Obrigada!', 'muito obrigado', 'valeu', 'vlw', 'combinado', 'certo', 'entendi', 'perfeito', 'show', 'joia', 'até mais', 'até já',
  'tchau', 'pode deixar', 'tranquilo', '👍', '🙏🙏', '😊', 'kkk', 'rsrs', 'ok obrigado até mais', 'Ah tá', 'aham', 'uhum', 'Ok 👍',
  '🎤 tá bom, obrigado']) {
  assert.equal(ehSoConfirmacao(t), true, `devia ser só confirmação: "${t}"`); casos++
}

// Tem pergunta, resposta ou assunto: precisa de resposta
for (const t of ['', '   ', '?', 'ok?', 'tá bom, e o preço?', 'quanto fica', 'sim', 'não', 'quero', 'pode ser', 'isso', 'oi', 'olá',
  'bom dia', 'boa tarde', 'ok vou levar amanhã', 'obrigado, mas e a garantia', 'iPhone 12', 'ok é um moto g04', 'tá caro',
  'ok então quero a oled', 'vou aí hoje', '14h', 'ok ok ok ok ok ok ok ok', 'Tabom, qual o endereço']) {
  assert.equal(ehSoConfirmacao(t), false, `não é só confirmação: "${t}"`); casos++
}

const loja = 'Tudo certo, então! Pode vir hoje até as 14h para ficar pronto até as 17h. Qualquer dúvida é só chamar. 😊'

// O caso da conversa real: duas confirmações seguidas depois de uma mensagem sem pergunta
assert.equal(deveCalar(['Tabom', 'Intao'], loja), true, 'caso real'); casos++
assert.equal(deveCalar(['Tabom intao'], 'Até daqui a pouco, então! Qualquer dúvida é só chamar.'), true); casos++
// A loja deixou uma pergunta em aberto: o "ok" é resposta
assert.equal(deveCalar(['ok'], 'Fica R$ 230, em até 10x sem juros. Quer agendar?'), false, 'pergunta em aberto'); casos++
assert.equal(deveCalar(['tá bom'], 'Qual é o modelo? Assim eu já passo o valor.'), false, 'pergunta no meio'); casos++
// Uma das mensagens tem assunto
assert.equal(deveCalar(['ok', 'qual o endereço mesmo'], loja), false, 'uma delas pergunta'); casos++
// Conversa nova, sem mensagem da loja ainda: nunca cala
assert.equal(deveCalar(['ok'], null), false, 'sem mensagem da loja'); casos++
assert.equal(deveCalar([], loja), false, 'sem mensagem do cliente'); casos++

// O agente decide calar: a marca sozinha, com ou sem espaço em volta
assert.equal(MARCA_SILENCIO, '[SILENCIO]')
assert.equal(pediuSilencio('[SILENCIO]'), true); casos++
assert.equal(pediuSilencio('  [SILENCIO]\n'), true); casos++
assert.equal(pediuSilencio('[silêncio]'), true, 'com acento e minúsculas'); casos++
assert.equal(pediuSilencio('Até já! [SILENCIO]'), true, 'marca com texto junto: vale o silêncio'); casos++
assert.equal(pediuSilencio('Até já!'), false); casos++
assert.equal(pediuSilencio(''), false); casos++

console.log(`encerramento: ${casos} casos ok`)
