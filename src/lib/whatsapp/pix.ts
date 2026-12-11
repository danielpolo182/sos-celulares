// src/lib/whatsapp/pix.ts
// Pix que o agente envia pelo WhatsApp: a chave da loja, o código copia e cola e as mensagens.
// Módulo puro, sem dependências do projeto: o roteiro conferir-pix.mjs o carrega direto.

export type TipoDeChavePix = 'telefone' | 'cpf' | 'cnpj' | 'email' | 'aleatoria'

/** Guardado em wa_config.bot_config.pix. */
export type ConfigPix = {
  tipo: TipoDeChavePix
  /** Chave já limpa: telefone com DDD e sem DDI, CPF e CNPJ só com dígitos. Vazia = o agente não envia Pix. */
  chave: string
  /** Nome que aparece no banco de quem paga; vai na mensagem para o cliente conferir. */
  titular: string
  cidade: string
  /** Usa a mensagem do WhatsApp com o botão "Copiar código Pix". Liga só depois de testada. */
  botao: boolean
}

export const TIPOS_DE_CHAVE: { id: TipoDeChavePix; rotulo: string }[] = [
  { id: 'telefone', rotulo: 'Celular' },
  { id: 'cpf', rotulo: 'CPF' },
  { id: 'cnpj', rotulo: 'CNPJ' },
  { id: 'email', rotulo: 'E-mail' },
  { id: 'aleatoria', rotulo: 'Chave aleatória' },
]

export const PIX_PADRAO: ConfigPix = { tipo: 'telefone', chave: '', titular: '', cidade: '', botao: false }

function limparChave(tipo: TipoDeChavePix, bruto: string): string {
  const texto = bruto.trim()
  const digitos = texto.replace(/\D/g, '')
  if (tipo === 'telefone') {
    const semDDI = digitos.length >= 12 && digitos.startsWith('55') ? digitos.slice(2) : digitos
    return semDDI.length === 10 || semDDI.length === 11 ? semDDI : ''
  }
  if (tipo === 'cpf') return digitos.length === 11 ? digitos : ''
  if (tipo === 'cnpj') return digitos.length === 14 ? digitos : ''
  if (tipo === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(texto) && texto.length <= 77 ? texto.toLowerCase() : ''
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(texto) ? texto.toLowerCase() : ''
}

export function lerConfigPix(bruto: unknown): ConfigPix {
  const b = (bruto && typeof bruto === 'object' ? bruto : {}) as Record<string, unknown>
  const tipo = TIPOS_DE_CHAVE.some(t => t.id === b.tipo) ? (b.tipo as TipoDeChavePix) : 'telefone'
  return {
    tipo,
    chave: limparChave(tipo, String(b.chave ?? '')),
    titular: String(b.titular ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
    cidade: String(b.cidade ?? '').replace(/\s+/g, ' ').trim().slice(0, 40),
    botao: b.botao === true,
  }
}

/** O agente só fala de Pix com a chave válida e o nome do titular cadastrados. */
export const pixConfigurado = (c: ConfigPix | null | undefined): c is ConfigPix => !!c && c.chave !== '' && c.titular !== ''

/** A chave como o Banco Central a registra: telefone com +55 na frente. */
export const chaveNoBanco = (c: ConfigPix) => (c.tipo === 'telefone' ? `+55${c.chave}` : c.chave)

/** A chave como o cliente digita ou cola no aplicativo do banco. */
export const chaveParaOCliente = (c: ConfigPix) => c.chave

const NOME_DO_TIPO: Record<TipoDeChavePix, string> = {
  telefone: 'celular', cpf: 'CPF', cnpj: 'CNPJ', email: 'e-mail', aleatoria: 'chave aleatória',
}

// O código só aceita letras sem acento, números e espaço
const semAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const PARTICULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'e'])
const MAX_NOME = 25
const MAX_CIDADE = 15

/** O nome do titular no espaço de 25 letras do código: abrevia os nomes do meio antes de cortar. */
export function nomeNoCodigo(titular: string): string {
  const partes = semAcentos(titular).split(' ').filter(Boolean)
  const junto = () => partes.join(' ')
  for (let i = 1; i < partes.length - 1 && junto().length > MAX_NOME; i++) {
    if (!PARTICULAS.has(partes[i].toLowerCase())) partes[i] = partes[i][0]
  }
  if (junto().length > MAX_NOME) {
    for (let i = partes.length - 2; i >= 1; i--) if (PARTICULAS.has(partes[i].toLowerCase())) partes.splice(i, 1)
  }
  return junto().slice(0, MAX_NOME).trim() || 'LOJA'
}

/** Dígito verificador do código Pix: CRC-16/CCITT-FALSE, em quatro letras hexadecimais maiúsculas. */
export function crc16(texto: string): string {
  let crc = 0xffff
  for (const byte of new TextEncoder().encode(texto)) {
    crc ^= byte << 8
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

const campo = (id: string, valor: string) => `${id}${String(valor.length).padStart(2, '0')}${valor}`
const temValor = (valor: number | null | undefined): valor is number => typeof valor === 'number' && Number.isFinite(valor) && valor > 0

/**
 * O "Pix copia e cola" da chave da loja, no padrão do Banco Central. Com valor, o banco do cliente
 * já abre com ele preenchido; sem valor, o cliente digita.
 */
export function codigoCopiaECola(c: ConfigPix, pedido: { valor?: number | null; os?: number | null }): string {
  const cidade = semAcentos(c.cidade).toUpperCase().slice(0, MAX_CIDADE).trim() || 'BRASIL'
  const semCrc =
    campo('00', '01') +
    campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chaveNoBanco(c))) +
    campo('52', '0000') +
    campo('53', '986') +
    (temValor(pedido.valor) ? campo('54', pedido.valor.toFixed(2)) : '') +
    campo('58', 'BR') +
    campo('59', nomeNoCodigo(c.titular)) +
    campo('60', cidade) +
    campo('62', campo('05', pedido.os ? `OS${pedido.os}` : '***')) +
    '6304'
  return semCrc + crc16(semCrc)
}

const reais = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`

/**
 * As duas mensagens de texto do Pix. A segunda traz só o que o cliente precisa copiar (o código
 * com o valor, ou a chave), para ele segurar o dedo nela e copiar inteira.
 */
export function mensagensDoPix(c: ConfigPix, pedido: { valor: number | null; os: number | null }): [string, string] {
  if (temValor(pedido.valor)) {
    return [
      `Pix${pedido.os ? ` da OS ${pedido.os}` : ''}: ${reais(pedido.valor)}\n` +
      `Titular: ${c.titular}\n` +
      'Copie a próxima mensagem inteira e cole no aplicativo do seu banco, na opção Pix Copia e Cola. O valor já vai preenchido.',
      codigoCopiaECola(c, pedido),
    ]
  }
  return [
    `Nossa chave Pix é o ${NOME_DO_TIPO[c.tipo]} da próxima mensagem.\n` +
    `Titular: ${c.titular}\n` +
    'É só copiar a mensagem inteira e colar no aplicativo do seu banco.',
    chaveParaOCliente(c),
  ]
}

const TIPO_NA_META: Record<TipoDeChavePix, string> = { telefone: 'PHONE', cpf: 'CPF', cnpj: 'CNPJ', email: 'EMAIL', aleatoria: 'EVP' }

/**
 * Mensagem do WhatsApp com o botão "Copiar código Pix" (pedido com pagamento por Pix, só no Brasil).
 * Precisa de valor. O formato é o da documentação da Meta; a YCloud não o documenta para o Brasil.
 */
export function corpoComBotao(c: ConfigPix, pedido: { valor: number; os: number | null; referencia: string }) {
  const quantia = { value: Math.round(pedido.valor * 100), offset: 100 }
  const oQue = pedido.os ? `OS ${pedido.os}` : 'Pagamento na loja'
  return {
    type: 'interactive' as const,
    interactive: {
      type: 'order_details',
      body: { text: `Pix${pedido.os ? ` da OS ${pedido.os}` : ''}: ${reais(pedido.valor)}\nTitular: ${c.titular}\nToque em Copiar código Pix e cole no aplicativo do seu banco.` },
      action: {
        name: 'review_and_pay',
        parameters: {
          reference_id: pedido.referencia,
          type: 'digital-goods',
          payment_type: 'br',
          payment_settings: [{
            type: 'pix_dynamic_code',
            pix_dynamic_code: { code: codigoCopiaECola(c, pedido), merchant_name: c.titular, key: chaveNoBanco(c), key_type: TIPO_NA_META[c.tipo] },
          }],
          currency: 'BRL',
          total_amount: quantia,
          order: {
            status: 'pending',
            tax: { value: 0, offset: 100, description: '' },
            items: [{ retailer_id: pedido.os ? `os-${pedido.os}` : 'servico', name: oQue, amount: quantia, quantity: 1 }],
            subtotal: quantia,
          },
        },
      },
    },
  }
}

type OsParaPix = { status: string; pago: boolean | null; valor_final: number | null; valor_orcamento: number | null; desconto: number | null }

/** O que dá para cobrar de uma OS por Pix: o valor do sistema, nunca um valor que a IA escreveu. */
export function situacaoDaOsParaPix(os: OsParaPix): { situacao: 'cobrar' | 'paga' | 'encerrada' | 'sem_valor'; valor: number } {
  if (os.status === 'entregue' || os.status === 'cancelada') return { situacao: 'encerrada', valor: 0 }
  if (os.pago === true) return { situacao: 'paga', valor: 0 }
  const valor = Math.max(0, Number(os.valor_final ?? os.valor_orcamento ?? 0) - Number(os.desconto ?? 0))
  return valor > 0 ? { situacao: 'cobrar', valor } : { situacao: 'sem_valor', valor: 0 }
}
