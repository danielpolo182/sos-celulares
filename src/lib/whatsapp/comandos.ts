// src/lib/whatsapp/comandos.ts
// Comandos que o responsável manda ao agente pelo WhatsApp, sempre começando por ponto:
// .pendencias, .consulta7 resposta, .consulta7 .cancelar, .consulta7 .memoria resposta, .memoria texto, .comandos.
// Um comando nunca vira resposta a cliente por engano: o que não der para entender volta como aviso a ele.
// Módulo puro, sem dependências do projeto: conferir-comandos.mjs o carrega direto.

export type Comando =
  | { tipo: 'comandos' }
  | { tipo: 'pendencias' }
  | { tipo: 'ver'; numero: number }
  /** `memoria`: além de responder o cliente, a resposta fica guardada para sempre. */
  | { tipo: 'responder'; numero: number; texto: string; memoria: boolean }
  | { tipo: 'cancelar'; numero: number }
  | { tipo: 'memoria'; texto: string }
  | { tipo: 'memorias' }
  | { tipo: 'esquecer'; numero: number }
  | { tipo: 'invalido'; motivo: string }

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const PALAVRAS: Record<string, 'comandos' | 'pendencias' | 'consulta' | 'memoria' | 'memorias' | 'esquecer'> = {
  comandos: 'comandos', comando: 'comandos', ajuda: 'comandos',
  pendencias: 'pendencias', pendencia: 'pendencias', pendentes: 'pendencias', consultas: 'pendencias',
  consulta: 'consulta',
  memoria: 'memoria', memorizar: 'memoria', lembrar: 'memoria',
  memorias: 'memorias',
  esquecer: 'esquecer', esquece: 'esquecer', esqueca: 'esquecer',
}

/** Separa ".palavra resto"; null quando o texto não começa por ponto seguido de letra. */
function palavraComPonto(texto: string): { palavra: string; escrita: string; resto: string } | null {
  const m = texto.match(/^\.\s?([A-Za-zÀ-ÿ]+)([\s\S]*)$/)
  return m ? { palavra: semAcento(m[1]), escrita: `.${m[1]}`, resto: m[2].trim() } : null
}

/** Lê a mensagem do responsável. Devolve null quando não é comando (ela segue o caminho normal). */
export function lerComando(mensagem: string): Comando | null {
  const inicio = palavraComPonto(mensagem.trim())
  if (!inicio) return null
  const { resto } = inicio

  switch (PALAVRAS[inicio.palavra]) {
    case 'comandos': return { tipo: 'comandos' }
    case 'pendencias': return { tipo: 'pendencias' }
    case 'memorias': return { tipo: 'memorias' }
    case 'memoria':
      return resto ? { tipo: 'memoria', texto: resto } : { tipo: 'invalido', motivo: 'Faltou o texto para guardar. Exemplo: .memoria não fazemos entrega de aparelhos' }
    case 'esquecer': {
      const n = resto.match(/^#?\s*(\d{1,4})$/)
      return n ? { tipo: 'esquecer', numero: Number(n[1]) } : { tipo: 'invalido', motivo: 'Faltou o número da memória. Mande .memorias para ver a lista e depois, por exemplo, .esquecer 2' }
    }
    case 'consulta': return lerConsulta(resto)
    default:
      return { tipo: 'invalido', motivo: `Não conheço o comando "${inicio.escrita}".` }
  }
}

function lerConsulta(resto: string): Comando {
  const m = resto.match(/^#?\s*(\d{1,4})(?!\d)([\s\S]*)$/)
  if (!m) return { tipo: 'invalido', motivo: 'Faltou o número da consulta. Exemplo: .consulta7 pode fazer por 380' }
  const numero = Number(m[1])
  const depois = m[2].trim()
  if (!depois) return { tipo: 'ver', numero }

  const semTexto: Comando = { tipo: 'invalido', motivo: `Faltou o texto da resposta. Exemplo: .consulta${numero} pode fazer por 380` }
  const sub = palavraComPonto(depois)
  if (sub) {
    if (['cancelar', 'cancela', 'ignorar'].includes(sub.palavra)) return { tipo: 'cancelar', numero }
    if (['memoria', 'memorizar', 'lembrar'].includes(sub.palavra)) return sub.resto ? { tipo: 'responder', numero, texto: sub.resto, memoria: true } : semTexto
    if (['responder', 'resposta'].includes(sub.palavra)) {
      const texto = sub.resto.replace(/^:\s*/, '')
      return texto ? { tipo: 'responder', numero, texto, memoria: false } : semTexto
    }
    return { tipo: 'invalido', motivo: `Não conheço "${sub.escrita}" depois do número da consulta.` }
  }

  if (semAcento(depois) === 'cancelar') return { tipo: 'cancelar', numero }
  // "responder" na frente é opcional: ".consulta7 responder pode fazer" e ".consulta7 pode fazer" dão no mesmo
  const texto = depois.replace(/^respo(?:nder|sta)\b:?\s*/i, '')
  return texto ? { tipo: 'responder', numero, texto, memoria: false } : semTexto
}

/** Aviso mandado ao responsável quando o comando não foi entendido. */
export function textoDoComandoInvalido(motivo: string): string {
  return `${motivo}\nNão mandei nada a nenhum cliente. Mande .comandos para ver a lista de comandos.`
}

/**
 * Número da próxima consulta. `recentes` são os números das consultas abertas nas últimas 24 horas:
 * enquanto houver consulta recente o número só cresce, e depois de 24 horas sem nenhuma recomeça em 1.
 */
export function proximoNumero(recentes: number[]): number {
  return recentes.length ? Math.max(...recentes) + 1 : 1
}

export function esperaPorExtenso(minutos: number): string {
  const m = Math.max(0, Math.round(minutos))
  if (m === 0) return 'agora'
  if (m < 60) return `há ${m} min`
  const resto = m % 60
  return `há ${Math.floor(m / 60)} h${resto ? ` ${String(resto).padStart(2, '0')} min` : ''}`
}

export function textoDosComandos(): string {
  return [
    'Comandos (mande daqui, sempre começando por ponto):',
    '.pendencias: lista as consultas em aberto',
    '.consulta7: mostra a consulta 7 inteira',
    '.consulta7 sua resposta: respondo o cliente da consulta 7',
    '.consulta7 .memoria sua resposta: respondo o cliente e guardo a resposta para sempre, sem perguntar de novo sobre isso',
    '.consulta7 .cancelar: tiro a consulta 7 da lista sem mandar nada ao cliente',
    '.memoria texto: guardo uma orientação para sempre',
    '.memorias: lista o que está guardado para sempre',
    '.esquecer 2: apago a memória 2 da lista',
    '.comandos: esta lista',
    '',
    'Responder citando a mensagem da consulta continua valendo.',
  ].join('\n')
}

export type Pendencia = {
  numero: number
  /** Nome e telefone do cliente, como aparecem nas mensagens ao responsável. */
  cliente: string
  assunto: string
  pergunta: string
  /** Há quantos minutos a consulta foi aberta. */
  minutos: number
  /** O prazo de resposta já passou e o cliente foi avisado de que a loja ainda está confirmando. */
  vencida: boolean
}

const MAXIMO_NA_LISTA = 15
const umaLinha = (texto: string, limite: number) => {
  const t = texto.replace(/\s+/g, ' ').trim()
  return t.length > limite ? `${t.slice(0, limite - 1)}…` : t
}
const espera = (p: Pendencia) => `${esperaPorExtenso(p.minutos)}${p.vencida ? ', prazo vencido' : ''}`

export function textoDasPendencias(itens: Pendencia[]): string {
  if (itens.length === 0) return 'Nenhuma consulta em aberto.'
  const quantas = itens.length === 1 ? '1 consulta em aberto' : `${itens.length} consultas em aberto`
  const linhas = itens.slice(0, MAXIMO_NA_LISTA).map(p => `${p.numero}) ${p.cliente}: ${p.assunto} (${espera(p)})\n   ${umaLinha(p.pergunta, 220)}`)
  const sobra = itens.length > MAXIMO_NA_LISTA ? `\n… e mais ${itens.length - MAXIMO_NA_LISTA}.` : ''
  const n = itens[0].numero
  return `${quantas}:\n${linhas.join('\n')}${sobra}\n\nPara responder: .consulta${n} sua resposta\nPara tirar da lista sem responder: .consulta${n} .cancelar`
}

export function textoDaConsulta(p: Pendencia): string {
  return `Consulta ${p.numero} (${espera(p)})\nCliente: ${p.cliente}\nAssunto: ${p.assunto}\n\n${p.pergunta.trim()}\n\n`
    + `Para responder: .consulta${p.numero} sua resposta\nPara tirar da lista sem responder: .consulta${p.numero} .cancelar`
}

export type Memoria = {
  assunto: string
  resposta: string
  /** Veio de uma consulta respondida com .memoria (o assunto é o da consulta); senão é uma orientação solta. */
  daConsulta: boolean
}

const linhaDaMemoria = (m: Memoria) => (m.daConsulta ? `${umaLinha(m.assunto, 140)}: ${umaLinha(m.resposta, 400)}` : umaLinha(m.resposta, 400))

export function textoDasMemorias(itens: Memoria[]): string {
  if (itens.length === 0) return 'Nenhuma memória permanente guardada. Para guardar: .memoria texto'
  const quantas = itens.length === 1 ? '1 memória permanente' : `${itens.length} memórias permanentes`
  return `${quantas}:\n${itens.map((m, i) => `${i + 1}) ${linhaDaMemoria(m)}`).join('\n')}\n\nPara apagar uma: .esquecer 1`
}

/** Trecho do prompt do agente com o que o responsável mandou guardar para sempre. Vazio quando não há nada. */
export function secaoDeMemorias(itens: Memoria[]): string {
  if (itens.length === 0) return ''
  const linhas = itens.map(m => (m.daConsulta ? `- Sobre "${umaLinha(m.assunto, 140)}": ${umaLinha(m.resposta, 400)}` : `- ${umaLinha(m.resposta, 400)}`))
  return 'Orientações permanentes do responsável (ele já respondeu e pediu para não ser consultado de novo sobre estes assuntos: '
    + 'use-as para responder o cliente e não chame perguntar_ao_responsavel por causa deles, mesmo que as instruções acima mandem consultar; '
    + 'cada uma vale para qualquer cliente):\n'
    + `${linhas.join('\n')}\n\n`
}
