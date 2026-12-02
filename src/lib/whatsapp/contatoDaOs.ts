// src/lib/whatsapp/contatoDaOs.ts
// Botão de WhatsApp da ordem de serviço: em vez de abrir o aplicativo, abre a caixa de entrada do
// OctaOS na conversa do cliente. Dentro das 24 horas da última mensagem dele, o texto do status vai
// como mensagem comum; fora, só passa modelo aprovado (entrada, pronta, entregue) ou o aplicativo.
// Módulo puro, sem dependências do projeto: as telas e conferir-contato-da-os.mjs o carregam direto.

export const EVENTO_CONTATO_DA_OS = 'octaos:contato-da-os'

/** Abaixo desta largura a caixa de entrada (lista + conversa) não cabe: o botão segue pelo aplicativo. */
export const LARGURA_MINIMA_DA_CAIXA = 900

export type ContatoDaOS = { osId: string; status: string; telefone: string | null; mensagem: string }

/** O que /api/whatsapp/os-contato devolve ao abrir o contato. */
export type RespostaDoContato = {
  /** null quando o cliente ainda não tem conversa: ela nasce quando o primeiro aviso sai. */
  conversa: { id: string; telefone: string; nome_contato: string | null; status: 'bot' | 'humano' | 'resolvida'; atualizado_em: string } | null
  cliente: { nome: string | null; telefone: string }
  janelaAberta: boolean
  /** Modelo aprovado deste status, com o texto como o cliente recebe; null se o status não tem modelo. */
  aviso: { texto: string; enviadoEm: string | null } | null
}

/** Status da OS que têm modelo aprovado na Meta, e qual aviso cada um dispara. */
export function eventoDoStatus(status: string): 'entrada' | 'pronta' | 'entregue' | null {
  if (status === 'aberta') return 'entrada'
  return status === 'pronta' || status === 'entregue' ? status : null
}

export function linkDoAplicativo(telefone: string | null, mensagem: string): string {
  const d = (telefone ?? '').replace(/\D/g, '')
  const numero = !d ? '' : d.startsWith('55') && d.length >= 12 ? d : `55${d}`
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`
}

/** Por onde a mensagem pode sair: texto livre, modelo aprovado ou só pelo aplicativo do celular. */
export function caminhoDoContato(args: { janelaAberta: boolean; temModelo: boolean }): 'texto' | 'modelo' | 'aplicativo' {
  if (args.janelaAberta) return 'texto'
  return args.temModelo ? 'modelo' : 'aplicativo'
}

/**
 * Chamado pelos botões de WhatsApp da OS. O menu lateral, quando a loja tem o WhatsApp ligado e a tela
 * comporta a caixa de entrada, assume o pedido; sem isso, abre o aplicativo como sempre foi.
 * Tudo acontece dentro do clique, para o navegador não barrar a nova aba.
 */
export function contatarPeloWhatsApp(pedido: ContatoDaOS): void {
  const assumido = !window.dispatchEvent(new CustomEvent<ContatoDaOS>(EVENTO_CONTATO_DA_OS, { detail: pedido, cancelable: true }))
  if (!assumido) window.open(linkDoAplicativo(pedido.telefone, pedido.mensagem), '_blank')
}
