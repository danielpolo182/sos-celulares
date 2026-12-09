// Regras da aba Entregar da bancada: entrega rápida pelo número da OS, sem QR code
// de PIX, sem troco e sem retirada por terceiro (isso fica na página Entregar dispositivo).
// Conferência: node --no-warnings src/lib/bancada/conferir-entrega-rapida.mjs

export type FormaRapida = 'pix' | 'debito' | 'credito' | 'dinheiro'

export type OsRapida = {
  id: string; numero: number; status: string; pago: boolean | null
  valor_final: number | null; valor_orcamento: number | null; desconto: number | null
}

// Lê o valor digitado. Aceita vírgula ou ponto como decimal ("230,5", "230.50": o teclado
// numérico do Android costuma digitar ponto) e ponto de milhar em grupos certos ("1.230",
// "1.230,50"). Vazio, inválido ou negativo devolve NaN. "230.500" é 230 mil: por isso o
// botão de concluir mostra o valor lido (rotuloDeConcluir).
export function lerValor(texto: string): number {
  const t = String(texto ?? '').trim()
  if (!/^\d[\d.,]*$/.test(t)) return NaN

  let inteiro = t
  let fracao = ''
  const virgulas = t.split(',').length - 1
  if (virgulas > 1) return NaN
  if (virgulas === 1) {
    [inteiro, fracao] = t.split(',')
    if (fracao.includes('.')) return NaN
  } else {
    // Um ponto só, com até dois dígitos depois: é decimal
    const partes = t.split('.')
    if (partes.length === 2 && partes[1].length <= 2) [inteiro, fracao] = partes
  }
  if (inteiro.includes('.')) {
    // Ponto de milhar: primeiro grupo de 1 a 3 dígitos sem zero à esquerda, os demais com 3
    if (!/^[1-9]\d{0,2}(\.\d{3})+$/.test(inteiro)) return NaN
    inteiro = inteiro.replace(/\./g, '')
  }

  // Centavos montados pelos dígitos, para "230,505" não cair no erro de ponto flutuante
  const f = (fracao + '000').slice(0, 3)
  const centavos = Number(inteiro) * 100 + Number(f.slice(0, 2)) + (f[2] >= '5' ? 1 : 0)
  return Number.isFinite(centavos) ? centavos / 100 : NaN
}

// Valor combinado na OS: o final (ou o orçamento) menos o desconto
export function valorDaOS(os: Pick<OsRapida, 'valor_final' | 'valor_orcamento' | 'desconto'>): number {
  return Math.max(0, Number(os.valor_final ?? os.valor_orcamento ?? 0) - Number(os.desconto ?? 0))
}

// Texto que entra no campo de valor; OS sem valor deixa o campo vazio para ser digitado
export function textoDoValor(valor: number): string {
  return valor > 0 ? valor.toFixed(2).replace('.', ',') : ''
}

// Na tela aparece só o final do número, o bastante para conferir
export function finalDoTelefone(telefone: string | null | undefined): string {
  const d = String(telefone ?? '').replace(/\D/g, '')
  return d.length >= 8 ? `final ${d.slice(-4)}` : ''
}

export function situacaoParaEntrega(status: string): 'bloqueada' | 'pronta' | 'conferir' {
  if (status === 'entregue' || status === 'cancelada') return 'bloqueada'
  return status === 'pronta' ? 'pronta' : 'conferir'
}

export function podeConcluir(e: { status: string; jaPaga: boolean; valorTexto: string; forma: FormaRapida | null }): boolean {
  if (situacaoParaEntrega(e.status) === 'bloqueada') return false
  if (e.jaPaga) return true
  const valor = lerValor(e.valorTexto)
  if (Number.isNaN(valor)) return false
  return valor === 0 || e.forma !== null
}

// Corpo enviado a /api/os/entregar. Na entrega rápida o PIX vai como conferido na mão
// (não há QR code aqui) e o dinheiro como valor exato (não há troco).
export function corpoDaEntrega(e: {
  osId: string; jaPaga: boolean; valorTexto: string; forma: FormaRapida | null; parcelas: number; maxParcelas: number
}): Record<string, unknown> {
  const valor = e.jaPaga ? 0 : lerValor(e.valorTexto)
  if (e.jaPaga || valor === 0 || e.forma === null) return { osId: e.osId, valor }

  const parcelas = e.forma === 'credito'
    ? Math.min(Math.max(1, e.maxParcelas), Math.max(1, Math.floor(Number(e.parcelas) || 1)))
    : 1
  return {
    osId: e.osId, valor, forma: e.forma, parcelas,
    ...(e.forma === 'pix' ? { pixConferidoNaMao: true } : {}),
    ...(e.forma === 'dinheiro' ? { valorRecebido: valor } : {}),
  }
}

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\s/g, ' ')

// O botão mostra o valor que o sistema entendeu: é a última conferência antes de lançar no caixa
export function rotuloDeConcluir(e: { jaPaga: boolean; valorTexto: string }): string {
  if (e.jaPaga) return 'Concluir sem cobrança'
  const valor = lerValor(e.valorTexto)
  if (Number.isNaN(valor)) return 'Concluir entrega'
  return valor === 0 ? 'Concluir sem cobrança' : `Concluir entrega · ${reais(valor)}`
}

// Sessão caída: o middleware redireciona a chamada para /login antes de a rota responder 401,
// e o navegador segue o redirecionamento. As duas formas querem dizer "faça login".
export function pediuLogin(r: { status: number; redirected: boolean; url: string }): boolean {
  if (r.status === 401) return true
  if (!r.redirected) return false
  try { return new URL(r.url).pathname === '/login' } catch { return false }
}

// A entrega só é dada como feita com a confirmação da rota, não com qualquer resposta 2xx
export function entregaGravada(ok: boolean, json: unknown): boolean {
  return ok && typeof json === 'object' && json !== null && (json as { ok?: unknown }).ok === true
}

// A OS é relida logo antes de concluir, porque o cartão pode ter ficado horas na tela:
// 'sumiu' (apagada ou fora de alcance), 'bloqueada' (entregue ou cancelada nesse meio-tempo),
// 'mudou' (situação, pagamento ou valor a cobrar diferentes) ou 'igual'.
export function mudancaDaOS(antes: OsRapida, agora: OsRapida | null): 'igual' | 'mudou' | 'bloqueada' | 'sumiu' {
  if (!agora) return 'sumiu'
  if (situacaoParaEntrega(agora.status) === 'bloqueada') return 'bloqueada'
  const igual = agora.status === antes.status && (agora.pago === true) === (antes.pago === true) && valorDaOS(agora) === valorDaOS(antes)
  return igual ? 'igual' : 'mudou'
}
