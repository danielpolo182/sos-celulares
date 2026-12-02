// src/lib/whatsapp/caixa.ts
// Filtros da lista de conversas da caixa de entrada do WhatsApp (InboxPanel).
// Módulo puro, sem dependências do projeto: conferir-caixa.mjs o carrega direto.
//
// "Todas" é a fila de atendimento: tudo menos o que está resolvido. "Resolvidas" existe para dar onde ver
// os avisos automáticos de OS (entrada, pronta), cuja conversa nasce resolvida porque não espera resposta.

export type StatusDaConversa = 'bot' | 'humano' | 'resolvida'
export type FiltroDaCaixa = 'todas' | 'humano' | 'bot' | 'resolvida'

export const FILTROS_DA_CAIXA: FiltroDaCaixa[] = ['todas', 'humano', 'bot', 'resolvida']

const ROTULOS: Record<FiltroDaCaixa, string> = { todas: 'Todas', humano: 'Humano', bot: 'Bot', resolvida: 'Resolvidas' }

export function rotuloDoFiltro(filtro: FiltroDaCaixa): string {
  return ROTULOS[filtro]
}

export function noFiltro(status: string, filtro: FiltroDaCaixa): boolean {
  return filtro === 'todas' ? status !== 'resolvida' : status === filtro
}

/** A caixa carrega só as conversas mais recentes: em "Resolvidas" a lista vazia não quer dizer que não existam. */
export function textoDeListaVazia(filtro: FiltroDaCaixa): string {
  return filtro === 'resolvida' ? 'Nenhuma conversa resolvida entre as mais recentes' : 'Nenhuma conversa'
}
