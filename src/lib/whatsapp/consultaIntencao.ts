// src/lib/whatsapp/consultaIntencao.ts
// O que fazer com a mensagem do responsável quando há consulta pendente: repassar ao cliente como
// resposta, fechar sem mandar nada (ele já resolveu por fora) ou perguntar de qual consulta ele fala.
// Antes só existia "repassar": um "pode ignorar, já falei com ela pelo meu número" voltava como a
// lista de pendências, ou ia para o cliente como se fosse resposta.
// Módulo puro, sem dependências do projeto: conferir-consulta-intencao.mjs o carrega direto.

/** Gravado em wa_consultas.resposta quando a consulta foi fechada sem resposta ao cliente. */
export const MARCA_RESOLVIDA_POR_FORA = '[resolvida por fora]'

export type ConsultaParaInterpretar = { cliente: string; assunto: string; pergunta: string }

/** O que a IA entendeu da mensagem; `consultas` são posições na lista de pendentes, a partir de 0. */
export type Interpretacao = { intencao: 'resposta' | 'resolvido' | 'duvida'; consultas: number[] }

export type Acao =
  | { tipo: 'responder'; indice: number; texto: string }
  | { tipo: 'resolver'; indices: number[] }
  | { tipo: 'listar' }

/** "2 pode fazer por 380": o número escolhe a consulta da lista enviada antes. */
export function numeroNoComeco(texto: string, total: number): { indice: number; resto: string } | null {
  const m = texto.trim().match(/^(\d{1,2})[\s).:-]+([\s\S]+)$/)
  if (!m) return null
  const indice = Number(m[1]) - 1
  const resto = m[2].trim()
  return indice >= 0 && indice < total && resto ? { indice, resto } : null
}

/** O texto que vai para a IA. Do cliente segue só o nome (ou o final do telefone), nunca o número inteiro. */
export function pedidoDeInterpretacao(
  pendentes: ConsultaParaInterpretar[], texto: string, citada: number | null
): { sistema: string; usuario: string } {
  const sistema = `Você classifica a mensagem que o responsável de uma assistência técnica de celulares mandou ao assistente de atendimento da loja. O assistente tem consultas aguardando a resposta dele.

Decida a intenção da mensagem:
- "resposta": traz informação para repassar ao cliente (preço, prazo, sim ou não, orientação, situação do aparelho). É o caso mais comum.
- "resolvido": o responsável avisa que já tratou do assunto com o cliente por fora (outro número, ligação, pessoalmente) ou pede para ignorar, cancelar ou tirar a consulta da lista. Nada deve ser enviado ao cliente.
- "duvida": a mensagem não tem relação com as consultas, ou não dá para saber se é resposta ou aviso.

Diga também a quais consultas ela se refere, pelos números da lista. Vale a consulta citada, o número no começo da mensagem, o nome do cliente, o aparelho, o número da OS, ou "todas", "essas duas" e parecidos (aí liste todos os números). Se não der para saber, deixe a lista vazia.

Exemplos:
- "pode fazer por 380" → {"intencao":"resposta","consultas":[]}
- "já está pronto, pode vir buscar" → {"intencao":"resposta","consultas":[]}
- "a do Motorola fica pronta amanhã" → {"intencao":"resposta","consultas":[número da consulta do Motorola]}
- "esse já estou falando com ela pelo meu whatsapp" → {"intencao":"resolvido","consultas":[número da consulta citada, se houver]}
- "pode ignorar essas duas, já respondi pelo meu pessoal" → {"intencao":"resolvido","consultas":[1,2]}
- "oi, quanto custa a tela do g04?" → {"intencao":"duvida","consultas":[]}

Responda só com o JSON, em uma linha, sem mais nada: {"intencao":"resposta" | "resolvido" | "duvida","consultas":[números]}`

  const lista = pendentes.map((c, i) => `${i + 1}) Cliente: ${c.cliente}\n   Assunto: ${c.assunto}\n   Pergunta: ${c.pergunta}`).join('\n')
  const citacao = citada !== null && pendentes[citada]
    ? `O responsável citou a consulta ${citada + 1} ao responder.`
    : 'O responsável não citou nenhuma consulta.'
  const usuario = `Consultas aguardando:\n${lista}\n\n${citacao}\n\nMensagem do responsável:\n"""\n${texto.trim()}\n"""`
  return { sistema, usuario }
}

/** Lê o JSON que a IA devolveu. Qualquer coisa fora do combinado vira null (vale o comportamento sem IA). */
export function lerInterpretacao(resposta: string, total: number): Interpretacao | null {
  const inicio = resposta.indexOf('{'), fim = resposta.lastIndexOf('}')
  if (inicio < 0 || fim <= inicio) return null
  let bruto: unknown
  try { bruto = JSON.parse(resposta.slice(inicio, fim + 1)) } catch { return null }
  if (!bruto || typeof bruto !== 'object') return null
  const { intencao, consultas } = bruto as { intencao?: unknown; consultas?: unknown }
  if (intencao !== 'resposta' && intencao !== 'resolvido' && intencao !== 'duvida') return null
  const indices = (Array.isArray(consultas) ? consultas : [])
    .map(n => Number(n) - 1)
    .filter(i => Number.isInteger(i) && i >= 0 && i < total)
  return { intencao, consultas: [...new Set(indices)].sort((a, b) => a - b) }
}

/**
 * Decide o que fazer. `citada` é a posição da consulta que ele citou (null se não citou).
 * Sem a interpretação da IA vale o que o agente já fazia: citação, número no começo ou consulta única
 * viram resposta ao cliente; fora disso ele pergunta.
 */
export function decidirAcao(args: {
  total: number; texto: string; citada: number | null; interpretacao: Interpretacao | null
}): Acao {
  const { total, citada, interpretacao } = args
  const texto = args.texto.trim()
  // Com uma consulta só não há o que escolher: "2 dias" é a resposta inteira
  const numero = total > 1 ? numeroNoComeco(texto, total) : null
  const unica = total === 1 ? 0 : null

  const comoAntes = (): Acao => {
    if (citada !== null) return { tipo: 'responder', indice: citada, texto }
    if (numero) return { tipo: 'responder', indice: numero.indice, texto: numero.resto }
    if (unica !== null) return { tipo: 'responder', indice: unica, texto }
    return { tipo: 'listar' }
  }
  if (!interpretacao) return comoAntes()

  if (interpretacao.intencao === 'resolvido') {
    const indices = new Set(interpretacao.consultas)
    if (citada !== null) indices.add(citada)
    if (indices.size === 0 && numero) indices.add(numero.indice)
    if (indices.size === 0 && unica !== null) indices.add(unica)
    return indices.size ? { tipo: 'resolver', indices: [...indices].sort((a, b) => a - b) } : { tipo: 'listar' }
  }

  if (interpretacao.intencao === 'resposta') {
    if (citada !== null) return { tipo: 'responder', indice: citada, texto }
    const palpite = interpretacao.consultas.length === 1 ? interpretacao.consultas[0] : null
    if (numero) {
      // "2 dias" pode ser o prazo de outra consulta, e não a consulta 2: se a IA discorda, pergunta
      if (palpite !== null && palpite !== numero.indice) return { tipo: 'listar' }
      return { tipo: 'responder', indice: numero.indice, texto: numero.resto }
    }
    if (palpite !== null) return { tipo: 'responder', indice: palpite, texto }
    if (unica !== null && interpretacao.consultas.length === 0) return { tipo: 'responder', indice: unica, texto }
    return { tipo: 'listar' }
  }

  // Dúvida: só segue como resposta se ele apontou a consulta do jeito combinado (citando ou pelo número)
  if (citada !== null) return { tipo: 'responder', indice: citada, texto }
  if (numero) return { tipo: 'responder', indice: numero.indice, texto: numero.resto }
  return { tipo: 'listar' }
}

/** Lista de pendentes mandada ao responsável quando não deu para saber de qual consulta ele fala. */
export function textoDaLista(linhas: string[]): string {
  const quantas = linhas.length === 1 ? '1 consulta' : `${linhas.length} consultas`
  return `Tenho ${quantas} aguardando:\n${linhas.join('\n')}\n\n`
    + 'Para eu repassar ao cliente, responda citando a consulta ou comece pelo número dela (ex.: "1 pode fazer por 380").\n'
    + 'Se você já resolveu por fora, me avise (ex.: "já resolvi a 1" ou "já resolvi todas") que eu tiro da lista sem mandar nada.'
}

/** Confirmação mandada ao responsável depois de fechar consultas sem responder o cliente. */
export function textoDaConfirmacao(linhas: string[]): string {
  const quem = linhas.length === 1 ? 'ao cliente' : 'aos clientes'
  return `✅ Tirei da lista, sem mandar nada ${quem}:\n${linhas.join('\n')}\n\nSe entendi errado, responda o cliente direto pelo WhatsApp da loja.`
}
