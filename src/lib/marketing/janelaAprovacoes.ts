// src/lib/marketing/janelaAprovacoes.ts
// Regras da janela Aprovações (a fila de publicações e a aba Resultados, abertas por cima do sistema):
// quando ela fecha, o que cada confirmação pergunta e as frases que dependem de número ou de data.
// Desenho da Duda em docs/marketing/painel/aprovacoes-janela/especificacao.md.
// Módulo puro, sem dependências do projeto: as telas e conferir-janela-aprovacoes.mjs o carregam direto.

/** Pedido para abrir a janela. O menu lateral ouve e assume; sem ninguém ouvindo, quem pediu navega para /aprovacoes. */
export const EVENTO_ABRIR_APROVACOES = 'octaos:abrir-aprovacoes'
/** Avisa que a janela fechou: o menu e a barra de cima releem o contador de pendentes. */
export const EVENTO_APROVACOES_FECHOU = 'octaos:aprovacoes-fechou'
/** /aprovacoes leva a /dashboard?aprovacoes=1, que abre a janela. */
export const PEDIDO_NO_ENDERECO = 'aprovacoes'

export type Acao = 'aprovar' | 'descartar' | 'publicar_agora' | 'cancelar' | 'tentar_de_novo'
export type Tom = 'certo' | 'andamento' | 'erro' | 'atencao'

export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

// ---------- abrir ----------

/** Chamado pelos botões que abrem a janela. Devolve false quando ninguém assumiu (página sem o menu lateral). */
export function pedirParaAbrirAprovacoes(): boolean {
  return !window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_APROVACOES, { cancelable: true }))
}

export function abrePeloEndereco(search: string): boolean {
  return new URLSearchParams(search).get(PEDIDO_NO_ENDERECO) === '1'
}

/** O mesmo endereço sem o pedido de abrir, para ele não reabrir a janela ao recarregar a página. */
export function enderecoSemOPedido(pathname: string, search: string, hash: string): string {
  const p = new URLSearchParams(search)
  p.delete(PEDIDO_NO_ENDERECO)
  const resto = p.toString()
  return pathname + (resto ? `?${resto}` : '') + hash
}

// ---------- fechar ----------

export type OrigemDoFechar = 'x' | 'esc' | 'veu' | 'voltar'

/**
 * O que fazer quando pedem para fechar. Durante uma ação (aprovar, publicar…) nada fecha, para a resposta
 * não se perder; com confirmação aberta, fecha só ela; com stories marcados, pergunta antes.
 */
export function aoPedirParaFechar(e: { origem: OrigemDoFechar; marcados: number; ocupado: boolean; confirmacaoAberta: boolean }):
  'fechar' | 'perguntar' | 'nada' | 'fechar_confirmacao' {
  if (e.ocupado) return 'nada'
  if (e.confirmacaoAberta) return 'fechar_confirmacao'
  return e.marcados > 0 ? 'perguntar' : 'fechar'
}

// ---------- confirmações ----------

export type PedidoDeConfirmacao =
  | { tipo: 'publicar'; titulo: string }
  | { tipo: 'descartar'; quantos: number }
  | { tipo: 'fechar'; quantos: number }
export type BotaoDaConfirmacao = { rotulo: string; estilo: 'comum' | 'principal' | 'perigo'; confirma: boolean }
export type Confirmacao = { titulo: string; texto: string; botoes: [BotaoDaConfirmacao, BotaoDaConfirmacao] }

/** Os botões vêm na ordem da tela: o principal por último. `confirma` diz qual deles executa o que foi pedido. */
export function confirmacao(p: PedidoDeConfirmacao): Confirmacao {
  if (p.tipo === 'publicar') return {
    titulo: `Publicar “${p.titulo}” no Instagram agora?`,
    texto: 'Sai na hora, sem esperar o horário da grade. Pode levar até um minuto.',
    botoes: [{ rotulo: 'Cancelar', estilo: 'comum', confirma: false }, { rotulo: 'Publicar agora', estilo: 'principal', confirma: true }],
  }
  if (p.tipo === 'descartar') return {
    titulo: `Descartar ${plural(p.quantos, 'item', 'itens')}?`,
    texto: 'A gravação no computador da loja não é apagada.',
    botoes: [{ rotulo: 'Cancelar', estilo: 'comum', confirma: false }, { rotulo: 'Descartar', estilo: 'perigo', confirma: true }],
  }
  return {
    titulo: 'Fechar sem aprovar?',
    texto: `Você marcou ${plural(p.quantos, 'story', 'stories')} e ainda não aprovou. Se fechar, a marcação se perde; `
      + `${p.quantos === 1 ? 'o story continua' : 'os stories continuam'} em Para aprovar.`,
    // Aqui o botão principal é o que mantém a janela aberta: fechar sem aprovar é a saída menos provável
    botoes: [{ rotulo: 'Fechar sem aprovar', estilo: 'comum', confirma: true }, { rotulo: 'Continuar aqui', estilo: 'principal', confirma: false }],
  }
}

// ---------- avisos e frases da fila ----------

type RespostaDaFila = { feitos?: number; recusados?: { motivo: string }[]; resultado?: string }

/** O aviso que aparece depois de uma ação, a partir do que /api/marketing/fila respondeu. null = nada a dizer. */
export function mensagemDaAcao(acao: Acao, r: RespostaDaFila): { texto: string; tom: 'certo' | 'erro' } | null {
  const feitos = r.feitos ?? 0, recusados = r.recusados ?? []
  const feito =
    acao === 'publicar_agora' ? (
      r.resultado === 'publicado' ? 'Publicado no Instagram.'
      : r.resultado === 'aguardando_meta' ? 'O Instagram ainda está processando o vídeo. Ele sai sozinho em alguns minutos.'
      : r.resultado === 'falhou' ? 'A publicação falhou. Veja o motivo no item.'
      : r.resultado === 'vai_tentar_de_novo' ? 'O Instagram recusou agora; o sistema vai tentar de novo sozinho.'
      : '')
    : acao === 'aprovar' ? `${plural(feitos, 'aprovado', 'aprovados')}. Veja ${feitos === 1 ? 'o horário' : 'os horários'} em Agendados.`
    : acao === 'descartar' ? `${plural(feitos, 'descartado', 'descartados')}.`
    : acao === 'cancelar' ? 'Voltou para a aprovação.'
    : 'Vai ser publicado em instantes.'
  const texto = [feitos ? feito : '', ...recusados.map((x) => x.motivo)].filter(Boolean).join(' ')
  return texto ? { texto, tom: recusados.length > 0 || r.resultado === 'falhou' ? 'erro' : 'certo' } : null
}

/** Frase à esquerda da barra de ações: `forte` vai em negrito. */
export function fraseDaBarra(marcados: number, total: number): { forte: string; resto: string } {
  if (marcados === 0) return { forte: '', resto: 'Marque os stories que você já conferiu.' }
  return { forte: `${marcados} de ${total}`, resto: ` ${marcados === 1 ? 'marcado' : 'marcados'}. O que for aprovado entra no próximo horário da grade.` }
}

const FUSO = 'America/Sao_Paulo'
const diaDe = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(d)

/** "Hoje às 18h00", "Amanhã às 7h30" ou "sáb., 29/11 às 12h00", na hora de Brasília. */
export function quando(iso: string | null, agora: Date = new Date()): string {
  if (!iso) return ''
  const d = new Date(iso)
  const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: 'numeric', minute: '2-digit' }).format(d).replace(':', 'h')
  const hoje = diaDe(agora), amanha = diaDe(new Date(agora.getTime() + 86_400_000)), ontem = diaDe(new Date(agora.getTime() - 86_400_000))
  const dia = diaDe(d) === hoje ? 'Hoje' : diaDe(d) === amanha ? 'Amanhã' : diaDe(d) === ontem ? 'Ontem'
    : new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, weekday: 'short', day: '2-digit', month: '2-digit' }).format(d)
  return `${dia} às ${hora}`
}

export type Etiqueta = { tom: 'verde' | 'vermelha' | 'ambar' | 'falha'; icone: string; texto: string }
type ItemComSituacao = { situacao: string; agendado_para: string | null; publicado_em: string | null; erro: string | null; atrasado: boolean }

/** A etiqueta de situação do cartão. Pendente não tem etiqueta; "falha" é texto vermelho solto, com o motivo. */
export function etiquetaDaSituacao(item: ItemComSituacao, agora: Date = new Date()): Etiqueta | null {
  if (item.situacao === 'aprovado') {
    return item.atrasado
      ? { tom: 'vermelha', icone: 'ti-alert-triangle', texto: `${quando(item.agendado_para, agora)} · atrasado` }
      : { tom: 'verde', icone: 'ti-calendar', texto: quando(item.agendado_para, agora) }
  }
  if (item.situacao === 'publicando') return { tom: 'ambar', icone: 'ti-loader-2', texto: 'Publicando…' }
  if (item.situacao === 'publicado') return { tom: 'verde', icone: 'ti-check', texto: `Publicado · ${quando(item.publicado_em, agora)}` }
  if (item.situacao === 'falhou') return { tom: 'falha', icone: 'ti-alert-triangle', texto: `Falhou: ${item.erro ?? 'motivo não informado'}` }
  return null
}

// ---------- frases da aba Resultados ----------

const inteiro = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })

/** A frase de comparação dos quatro números do topo: 7 dias contra a média das semanas anteriores. */
export function compararComMedia(valor: { atual: number | null; media: number | null }): { tom: 'acima' | 'abaixo' | 'neutro'; texto: string } {
  const { atual, media } = valor
  if (atual === null || media === null) return { tom: 'neutro', texto: 'ainda sem semanas anteriores para comparar' }
  const diferenca = Math.round((atual - media) * 10) / 10
  if (diferenca === 0) return { tom: 'neutro', texto: `igual à média das semanas anteriores (${inteiro(media)})` }
  return {
    tom: diferenca > 0 ? 'acima' : 'abaixo',
    texto: `${diferenca > 0 ? '▲' : '▼'} ${inteiro(Math.abs(diferenca))} ${diferenca > 0 ? 'acima' : 'abaixo'} da média das semanas anteriores (${inteiro(media)})`,
  }
}

/** Última linha de um Reels: compartilhar e salvar são o sinal que pesa; curtida e comentário, o sinal fraco. */
export function linhaDoReels(r: { compartilhamentos: number; salvos: number; curtidas: number; comentarios: number }): { fortes: string; fracos: string } {
  return {
    fortes: `${plural(r.compartilhamentos, 'compartilhamento', 'compartilhamentos')} · ${plural(r.salvos, 'salvo', 'salvos')}`,
    fracos: `${plural(r.curtidas, 'curtida', 'curtidas')} · ${plural(r.comentarios, 'comentário', 'comentários')}`,
  }
}

type StoryMedido = { poucos: boolean; alcance: number | null; views: number | null; saidas: number; avancou: number; visitas: number; respostas: number }

/**
 * A frase dos números de um story: "visto 16 vezes por 12 pessoas · 3 saíram · 12 pularam para o próximo".
 * `alcance` (pessoas diferentes) vai em destaque entre `antes` e `resto`; com menos de 5 espectadores não há número.
 * Saídas e pulos são toques, contados sobre o total de exibições.
 */
export function linhaDoStory(s: StoryMedido): { antes: string; alcance: string | null; resto: string } {
  if (s.poucos) return { antes: '', alcance: null, resto: 'Menos de 5 espectadores (o Instagram não informa o número)' }
  const alcance = s.alcance ?? 0
  const vistas = s.views ?? 0
  const pessoas = alcance === 1 ? 'pessoa' : 'pessoas'
  return {
    antes: vistas > 0 ? `visto ${plural(vistas, 'vez', 'vezes')} por ` : '',
    alcance: String(alcance),
    resto: ` ${pessoas}${vistas > 0 ? '' : alcance === 1 ? ' viu' : ' viram'}`
      + ` · ${plural(s.saidas, 'saiu', 'saíram')} · ${plural(s.avancou, 'pulou', 'pularam')} para o próximo`
      + (s.visitas > 0 ? ` · ${plural(s.visitas, 'visita', 'visitas')} ao perfil` : '')
      + (s.respostas > 0 ? ` · ${plural(s.respostas, 'resposta', 'respostas')}` : ''),
  }
}
