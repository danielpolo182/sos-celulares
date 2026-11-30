// src/lib/whatsapp/encerramento.ts
// Quando o agente deve ficar calado: o cliente só confirmou, agradeceu ou se despediu, e a loja
// não deixou pergunta em aberto. Sem isto todo "tá bom" recebia um "qualquer dúvida é só chamar",
// que puxava outro "tá bom", e a última palavra era sempre da loja.
// Módulo puro, sem dependências do projeto: conferir-encerramento.mjs o carrega direto.

/** Resposta do agente que significa "não envie nada": a conversa termina com a mensagem do cliente. */
export const MARCA_SILENCIO = '[SILENCIO]'

/** O agente pediu silêncio (a marca vale mesmo com acento, minúsculas ou texto junto). */
export const pediuSilencio = (resposta: string) => /\[\s*sil[eê]ncio\s*\]/i.test(resposta)

// Compara ignorando maiúsculas, acentos, pontuação, emoji e espaços a mais
const simplificar = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// Expressões inteiras de confirmação ou despedida ("pode" e "até" sozinhos ficam de fora: podem ser resposta)
const EXPRESSOES = ['pode deixar', 'de boa', 'ate mais', 'ate ja', 'ate logo', 'ate breve', 'ate daqui a pouco']

// Palavras que, sozinhas ou combinadas entre si, só confirmam, agradecem ou se despedem.
// De fora de propósito: "sim", "não", "quero", "isso" (respondem pergunta) e "oi", "olá", "bom dia" (abrem conversa).
const PALAVRAS = new Set(('ok okay okk okok oks blz beleza ta tah bom bem tabom tabem certo certinho entao intao entendi entendido '
  + 'combinado fechado perfeito otimo show top joia legal massa maravilha valeu vlw obrigado obrigada obrigadao obg obgd brigado '
  + 'brigada muito tchau tranquilo tranquila aham uhum hum ah ata amem abraco abracos abs').split(' '))
const RISADA = /^(k{2,}|(rs)+|(ha){2,}|(he){2,})$/
const MAX_PALAVRAS = 6

/** A mensagem do cliente é só confirmação, agradecimento ou despedida, sem pergunta nem assunto. */
export function ehSoConfirmacao(texto: string): boolean {
  const original = texto.trim()
  if (!original || original.includes('?')) return false
  let s = simplificar(original)
  // Só emoji ou pontuação ("👍", "🙏🙏")
  if (!s) return true
  for (const e of EXPRESSOES) s = s.replace(new RegExp(`(^| )${e}( |$)`, 'g'), ' ').trim()
  if (!s) return true
  const palavras = s.split(' ')
  return palavras.length <= MAX_PALAVRAS && palavras.every(p => PALAVRAS.has(p) || RISADA.test(p))
}

/**
 * O agente não responde quando tudo o que o cliente escreveu desde a última mensagem da loja é
 * confirmação e essa última mensagem não deixou pergunta em aberto. Conversa nova nunca é calada.
 */
export function deveCalar(mensagensDoCliente: string[], ultimaDaLoja: string | null | undefined): boolean {
  if (mensagensDoCliente.length === 0 || !ultimaDaLoja?.trim()) return false
  if (ultimaDaLoja.includes('?')) return false
  return mensagensDoCliente.every(ehSoConfirmacao)
}
