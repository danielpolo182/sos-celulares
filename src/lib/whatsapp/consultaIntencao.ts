// src/lib/whatsapp/consultaIntencao.ts
// O que fazer com a mensagem do responsável quando há consulta pendente: repassar ao cliente como
// resposta, fechar sem mandar nada (ele já resolveu por fora) ou perguntar de qual consulta ele fala.
//
// Para QUAL cliente a resposta vai nunca é palpite. Só três coisas escolhem a consulta: a mensagem que
// ele citou, o comando .consultaN (em comandos.ts) e, sem nenhum dos dois, a consulta da última
// mensagem que o agente mandou a ele, desde que não haja outra dentro do prazo. Fora disso o agente
// pergunta. Antes a IA apontava a consulta, e em 17/12/2026 a resposta a um aviso de garantia foi
// parar no cliente de outra consulta.
// Módulo puro, sem dependências do projeto: conferir-consulta-intencao.mjs o carrega direto.

/** Gravado em wa_consultas.resposta quando a consulta foi fechada sem resposta ao cliente. */
export const MARCA_RESOLVIDA_POR_FORA = '[resolvida por fora]'

export type ConsultaParaInterpretar = { cliente: string; assunto: string; pergunta: string }

/** O que a IA entendeu da mensagem; `consultas` são posições na lista de pendentes, a partir de 0. */
export type Interpretacao = { intencao: 'resposta' | 'resolvido' | 'duvida'; consultas: number[] }

/** Por que o agente não repassou a mensagem e devolveu a lista de consultas. */
export type MotivoDaLista = 'citou_outra' | 'sem_alvo' | 'duvida'

export type Acao =
  | { tipo: 'responder'; indice: number; texto: string }
  | { tipo: 'resolver'; indices: number[] }
  | { tipo: 'listar'; motivo: MotivoDaLista }

/**
 * O que ele citou ao responder: a posição de uma consulta pendente, 'outra' quando citou mensagem que
 * não é de consulta em aberto (aviso de garantia, confirmação, consulta já fechada) ou null se não citou.
 */
export type Citacao = number | 'outra' | null

/**
 * Para qual consulta vai uma resposta sem citação e sem comando. `ultima` é a posição da consulta cuja
 * mensagem (a consulta ou o lembrete de prazo) foi a última que o agente mandou a ele antes de ele
 * escrever; null se a última foi outra coisa. Só vale se nenhuma OUTRA consulta estiver dentro do prazo.
 */
export function alvoSemCitacao(ultima: number | null, noPrazo: boolean[]): number | null {
  if (ultima === null || ultima < 0 || ultima >= noPrazo.length) return null
  return noPrazo.some((aberta, i) => aberta && i !== ultima) ? null : ultima
}

/** O texto que vai para a IA. Do cliente segue só o nome (ou o final do telefone), nunca o número inteiro. */
export function pedidoDeInterpretacao(
  pendentes: ConsultaParaInterpretar[], texto: string, citada: number | null, rotulos?: number[]
): { sistema: string; usuario: string } {
  // Com número fixo, a lista vai com o número que o responsável vê nas mensagens
  const rotulo = (i: number) => rotulos?.[i] ?? i + 1
  const sistema = `Você classifica a mensagem que o responsável de uma assistência técnica de celulares mandou ao assistente de atendimento da loja. O assistente tem consultas aguardando a resposta dele.

Decida a intenção da mensagem:
- "resposta": traz informação para repassar ao cliente (preço, prazo, sim ou não, orientação, situação do aparelho). É o caso mais comum.
- "resolvido": o responsável avisa que já tratou do assunto com o cliente por fora (outro número, ligação, pessoalmente) ou pede para ignorar, cancelar ou tirar a consulta da lista. Nada deve ser enviado ao cliente.
- "duvida": a mensagem não tem relação com as consultas, é uma pergunta dele ao assistente, ou não dá para saber se é resposta ou aviso.

Diga também a quais consultas ela se refere, pelos números da lista. Vale a consulta citada, o número da consulta dito na mensagem ("a 7"), o nome do cliente, o aparelho, o número da OS, ou "todas", "essas duas" e parecidos (aí liste todos os números). Se não der para saber, deixe a lista vazia.

Exemplos:
- "pode fazer por 380" → {"intencao":"resposta","consultas":[]}
- "já está pronto, pode vir buscar" → {"intencao":"resposta","consultas":[]}
- "a do Motorola fica pronta amanhã" → {"intencao":"resposta","consultas":[número da consulta do Motorola]}
- "esse já estou falando com ela pelo meu whatsapp" → {"intencao":"resolvido","consultas":[número da consulta citada, se houver]}
- "pode ignorar essas duas, já respondi pelo meu pessoal" → {"intencao":"resolvido","consultas":[1,2]}
- "oi, quanto custa a tela do g04?" → {"intencao":"duvida","consultas":[]}
- "mas o que ele quer saber?" → {"intencao":"duvida","consultas":[]}

Responda só com o JSON, em uma linha, sem mais nada: {"intencao":"resposta" | "resolvido" | "duvida","consultas":[números]}`

  const lista = pendentes.map((c, i) => `${rotulo(i)}) Cliente: ${c.cliente}\n   Assunto: ${c.assunto}\n   Pergunta: ${c.pergunta}`).join('\n')
  const citacao = citada !== null && pendentes[citada]
    ? `O responsável citou a consulta ${rotulo(citada)} ao responder.`
    : 'O responsável não citou nenhuma consulta.'
  const usuario = `Consultas aguardando:\n${lista}\n\n${citacao}\n\nMensagem do responsável:\n"""\n${texto.trim()}\n"""`
  return { sistema, usuario }
}

/**
 * Lê o JSON que a IA devolveu. Qualquer coisa fora do combinado vira null (vale o comportamento sem IA).
 * Com `rotulos` (número fixo de cada consulta), os números da IA são esses, e não a posição na lista.
 */
export function lerInterpretacao(resposta: string, total: number, rotulos?: number[]): Interpretacao | null {
  const inicio = resposta.indexOf('{'), fim = resposta.lastIndexOf('}')
  if (inicio < 0 || fim <= inicio) return null
  let bruto: unknown
  try { bruto = JSON.parse(resposta.slice(inicio, fim + 1)) } catch { return null }
  if (!bruto || typeof bruto !== 'object') return null
  const { intencao, consultas } = bruto as { intencao?: unknown; consultas?: unknown }
  if (intencao !== 'resposta' && intencao !== 'resolvido' && intencao !== 'duvida') return null
  const indices = (Array.isArray(consultas) ? consultas : [])
    .map(n => (rotulos ? rotulos.indexOf(Number(n)) : Number(n) - 1))
    .filter(i => Number.isInteger(i) && i >= 0 && i < total)
  return { intencao, consultas: [...new Set(indices)].sort((a, b) => a - b) }
}

/**
 * Decide o que fazer com a mensagem. A IA só diz a intenção (resposta, resolvido ou dúvida) e pode
 * barrar um envio quando acha que a mensagem é de outra consulta; ela nunca escolhe o cliente.
 * Sem a interpretação da IA (falhou ou sem chave) valem só a citação e a regra da última mensagem.
 */
export function decidirAcao(args: {
  texto: string
  citada: Citacao
  /** Posição da consulta da última mensagem que o agente mandou a ele (ver alvoSemCitacao). */
  ultima: number | null
  /** Para cada consulta pendente, se ainda está dentro do prazo de resposta. */
  noPrazo: boolean[]
  interpretacao: Interpretacao | null
}): Acao {
  const { citada, interpretacao, noPrazo } = args
  const texto = args.texto.trim()
  const total = noPrazo.length

  // Citou outra coisa: a mensagem não é de nenhuma consulta em aberto e não vai para ninguém
  if (citada === 'outra') return { tipo: 'listar', motivo: 'citou_outra' }
  const alvo = alvoSemCitacao(args.ultima, noPrazo)

  if (interpretacao?.intencao === 'resolvido') {
    const indices = new Set(interpretacao.consultas)
    if (citada !== null) indices.add(citada)
    if (indices.size === 0 && total === 1) indices.add(0)
    if (indices.size === 0 && alvo !== null) indices.add(alvo)
    return indices.size ? { tipo: 'resolver', indices: [...indices].sort((a, b) => a - b) } : { tipo: 'listar', motivo: 'sem_alvo' }
  }

  // Citou a consulta: é dela, diga a IA o que disser
  if (citada !== null) return { tipo: 'responder', indice: citada, texto }
  if (interpretacao?.intencao === 'duvida') return { tipo: 'listar', motivo: 'duvida' }

  if (alvo === null) return { tipo: 'listar', motivo: 'sem_alvo' }
  // A IA acha que a mensagem fala de outra consulta (ou de mais de uma): na dúvida, pergunta
  const palpites = interpretacao?.consultas ?? []
  if (palpites.length > 0 && !(palpites.length === 1 && palpites[0] === alvo)) return { tipo: 'listar', motivo: 'sem_alvo' }
  return { tipo: 'responder', indice: alvo, texto }
}

/**
 * Lista de pendentes mandada ao responsável quando a mensagem dele não foi repassada a ninguém.
 * `exemplo` é o número de uma consulta da lista, para ensinar o comando; null quando as consultas
 * ainda não têm número fixo (falta rodar o SQL) e só a citação escolhe.
 */
export function textoDaLista(linhas: string[], motivo: MotivoDaLista, exemplo: number | null): string {
  const porque = {
    citou_outra: 'a mensagem que você citou não é de uma consulta em aberto',
    sem_alvo: 'não deu para ter certeza de qual consulta é a sua resposta',
    duvida: 'não entendi se isso é resposta de alguma consulta',
  }[motivo]
  const quantas = linhas.length === 1 ? '1 consulta em aberto' : `${linhas.length} consultas em aberto`
  const como = exemplo === null
    ? 'Para eu repassar ao cliente, responda citando a mensagem da consulta.\n'
      + 'Se você já resolveu por fora, cite a consulta e me avise (ex.: "já resolvi") que eu tiro da lista sem mandar nada.'
    : `Para eu repassar ao cliente, responda citando a mensagem da consulta ou mande: .consulta${exemplo} sua resposta\n`
      + `Para tirar da lista sem mandar nada ao cliente: .consulta${exemplo} .cancelar`
  return `Não mandei nada a nenhum cliente: ${porque}.\n\n${quantas}:\n${linhas.join('\n')}\n\n${como}`
}

/** Confirmação mandada ao responsável depois de fechar consultas sem responder o cliente. */
export function textoDaConfirmacao(linhas: string[]): string {
  const quem = linhas.length === 1 ? 'ao cliente' : 'aos clientes'
  return `✅ Tirei da lista, sem mandar nada ${quem}:\n${linhas.join('\n')}\n\nSe entendi errado, responda o cliente direto pelo WhatsApp da loja.`
}
