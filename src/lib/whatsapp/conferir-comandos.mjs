// Conferência dos comandos que o responsável manda ao agente pelo WhatsApp (.pendencias, .consulta7 ..., .memoria ...).
// Rodar: node --no-warnings src/lib/whatsapp/conferir-comandos.mjs   (o Node 24 carrega o TypeScript direto)
import assert from 'node:assert/strict'
import {
  lerComando, proximoNumero, esperaPorExtenso, textoDosComandos, textoDasPendencias, textoDaConsulta,
  textoDasMemorias, secaoDeMemorias, textoDoComandoInvalido,
} from './comandos.ts'

let casos = 0
const igual = (a, b, nota) => { assert.deepEqual(a, b, nota); casos++ }
const casa = (texto, padrao, nota) => { assert.match(texto, padrao, nota); casos++ }
const naoCasa = (texto, padrao, nota) => { assert.doesNotMatch(texto, padrao, nota); casos++ }

// ── O que não é comando segue o caminho normal ──
igual(lerComando('pode fazer por 380'), null)
igual(lerComando('...já vou'), null, 'reticências')
igual(lerComando('.'), null)
igual(lerComando('.50 centavos'), null, 'ponto e número não é comando')
igual(lerComando(''), null)
igual(lerComando('fica 380. consulta amanhã'), null, 'ponto no meio da frase')

// ── Lista de comandos e de pendências ──
igual(lerComando('.comandos'), { tipo: 'comandos' })
igual(lerComando('.Comandos'), { tipo: 'comandos' }, 'o teclado do celular põe maiúscula')
igual(lerComando('  .ajuda '), { tipo: 'comandos' })
igual(lerComando('.pendencias'), { tipo: 'pendencias' })
igual(lerComando('.Pendências'), { tipo: 'pendencias' }, 'com acento')
igual(lerComando('. pendencias'), { tipo: 'pendencias' }, 'espaço depois do ponto')
igual(lerComando('.pendentes'), { tipo: 'pendencias' })

// ── Consulta pelo número ──
igual(lerComando('.consulta3'), { tipo: 'ver', numero: 3 })
igual(lerComando('.consulta 3'), { tipo: 'ver', numero: 3 })
igual(lerComando('.Consulta12'), { tipo: 'ver', numero: 12 })
igual(lerComando('.consulta3 pode fazer por 380'), { tipo: 'responder', numero: 3, texto: 'pode fazer por 380', memoria: false })
igual(lerComando('.consulta3 responder pode fazer por 380'), { tipo: 'responder', numero: 3, texto: 'pode fazer por 380', memoria: false }, 'a palavra responder é opcional')
igual(lerComando('.consulta3 .responder pode fazer por 380'), { tipo: 'responder', numero: 3, texto: 'pode fazer por 380', memoria: false })
igual(lerComando('.consulta 3 Responder: fica pronto amanhã\nà tarde'), { tipo: 'responder', numero: 3, texto: 'fica pronto amanhã\nà tarde', memoria: false }, 'mantém a quebra de linha')
igual(lerComando('.consulta3 2 dias'), { tipo: 'responder', numero: 3, texto: '2 dias', memoria: false }, 'resposta que começa por número')
igual(lerComando('.consulta2 .cancelar'), { tipo: 'cancelar', numero: 2 })
igual(lerComando('.consulta2 cancelar'), { tipo: 'cancelar', numero: 2 }, 'sem o ponto, quando é só a palavra')
igual(lerComando('.consulta2 .Cancelar já falei com ela'), { tipo: 'cancelar', numero: 2 }, 'o que vem depois de .cancelar não vai para o cliente')
igual(lerComando('.consulta2 cancelar o pedido dele'), { tipo: 'responder', numero: 2, texto: 'cancelar o pedido dele', memoria: false }, 'frase que começa com cancelar é resposta')
igual(lerComando('.consulta5 .memoria não fazemos entrega de aparelhos, é possível pedir moto uber'),
  { tipo: 'responder', numero: 5, texto: 'não fazemos entrega de aparelhos, é possível pedir moto uber', memoria: true })
igual(lerComando('.consulta5 .Memória Não entregamos'), { tipo: 'responder', numero: 5, texto: 'Não entregamos', memoria: true })

// ── Memória permanente ──
igual(lerComando('.memoria não fazemos entrega de aparelhos'), { tipo: 'memoria', texto: 'não fazemos entrega de aparelhos' })
igual(lerComando('.memoria 2 películas por 50'), { tipo: 'memoria', texto: '2 películas por 50' }, 'número no texto continua no texto')
igual(lerComando('.memorias'), { tipo: 'memorias' })
igual(lerComando('.Memórias'), { tipo: 'memorias' })
igual(lerComando('.esquecer 2'), { tipo: 'esquecer', numero: 2 })
igual(lerComando('.esquecer2'), { tipo: 'esquecer', numero: 2 })

// ── Comando que não deu para entender nunca vira resposta a cliente ──
const invalido = texto => { const c = lerComando(texto); assert.equal(c?.tipo, 'invalido', texto); casos++; return c.motivo }
casa(invalido('.consulta'), /número/i)
casa(invalido('.consulta pode fazer por 380'), /número/i, 'sem número não escolhe cliente nenhum')
casa(invalido('.consulta3 .memoria'), /texto|resposta/i)
casa(invalido('.consulta3 responder'), /texto|resposta/i)
casa(invalido('.consulta3 .apagar tudo'), /\.apagar/)
casa(invalido('.memoria'), /texto/i)
casa(invalido('.esquecer'), /número/i)
casa(invalido('.pendecias'), /\.pendecias/, 'erro de digitação')
casa(textoDoComandoInvalido('Faltou o número.'), /^Faltou o número\.\nNão mandei nada a nenhum cliente\./)
casa(textoDoComandoInvalido('x'), /\.comandos/)

// ── Número fixo de cada consulta ──
igual(proximoNumero([]), 1, 'sem consulta nas últimas 24 horas recomeça em 1')
igual(proximoNumero([1, 2, 3]), 4)
igual(proximoNumero([7, 5]), 8, 'número já usado não volta enquanto houver consulta recente')

// ── Há quanto tempo a consulta espera ──
igual(esperaPorExtenso(0), 'agora')
igual(esperaPorExtenso(12), 'há 12 min')
igual(esperaPorExtenso(60), 'há 1 h')
igual(esperaPorExtenso(125), 'há 2 h 05 min')

// ── Textos para o responsável ──
casa(textoDosComandos(), /\.pendencias/)
casa(textoDosComandos(), /\.cancelar/)
casa(textoDosComandos(), /\.memoria/)
casa(textoDosComandos(), /\.esquecer/)

igual(textoDasPendencias([]), 'Nenhuma consulta em aberto.')
const pendencias = textoDasPendencias([
  { numero: 7, cliente: 'Maria (41) 99999-0000', assunto: 'prazo tela Motorola', pergunta: 'Qual o prazo\nda tela do Moto G54?', minutos: 12, vencida: false },
  { numero: 5, cliente: '(41) 98888-1234', assunto: 'andamento OS 658', pergunta: 'x'.repeat(400), minutos: 130, vencida: true },
])
casa(pendencias, /^2 consultas em aberto:/)
casa(pendencias, /\n7\) Maria \(41\) 99999-0000: prazo tela Motorola \(há 12 min\)\n {3}Qual o prazo da tela do Moto G54\?/)
casa(pendencias, /\n5\) \(41\) 98888-1234: andamento OS 658 \(há 2 h 10 min, prazo vencido\)/)
naoCasa(pendencias, /x{300}/, 'pergunta comprida é cortada')
casa(pendencias, /\.consulta7 /, 'ensina a responder usando um número da lista')
casa(textoDasPendencias([{ numero: 7, cliente: 'Maria', assunto: 'a', pergunta: 'b', minutos: 1, vencida: false }]), /^1 consulta em aberto:/)

const consulta = textoDaConsulta({ numero: 7, cliente: 'Maria', assunto: 'prazo tela', pergunta: 'Qual o prazo?\nEla tem pressa.', minutos: 12, vencida: false })
casa(consulta, /^Consulta 7 \(há 12 min\)\nCliente: Maria\nAssunto: prazo tela\n\nQual o prazo\?\nEla tem pressa\./)
casa(consulta, /\.consulta7 .*\n.*\.consulta7 \.cancelar/s)

// ── Memórias permanentes ──
const memorias = [
  { assunto: 'entrega de aparelho após as 18h', resposta: 'Não fazemos entrega, é possível pedir moto Uber.', daConsulta: true },
  { assunto: 'Película só na loja da XV 298', resposta: 'Película só na loja da XV 298', daConsulta: false },
]
igual(textoDasMemorias([]), 'Nenhuma memória permanente guardada. Para guardar: .memoria texto')
casa(textoDasMemorias(memorias), /^2 memórias permanentes:\n1\) entrega de aparelho após as 18h: Não fazemos entrega/)
casa(textoDasMemorias(memorias), /\n2\) Película só na loja da XV 298\n/, 'memória solta não repete o texto como assunto')
casa(textoDasMemorias(memorias), /\.esquecer 1/)
igual(secaoDeMemorias([]), '')
casa(secaoDeMemorias(memorias), /^Orientações permanentes do responsável/)
casa(secaoDeMemorias(memorias), /\n- Sobre "entrega de aparelho após as 18h": Não fazemos entrega, é possível pedir moto Uber\.\n- Película só na loja da XV 298\n\n$/)
casa(secaoDeMemorias(memorias), /perguntar_ao_responsavel/, 'diz ao agente para não consultar de novo')

console.log(`comandos do responsável: ${casos} casos ok`)
