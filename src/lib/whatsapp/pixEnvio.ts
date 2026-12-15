// src/lib/whatsapp/pixEnvio.ts
// Envio do Pix pelo agente: decide o que cobrar, manda as mensagens e grava na conversa.
import { SupabaseClient } from '@supabase/supabase-js'
import { WaConfig, sendMessage } from './send'
import { ConfigPix, chaveParaOCliente, mensagensDoPix, situacaoDaOsParaPix } from './pix'

export type PedidoDePix = { valor: number | null; os: number | null }

// Um segundo pedido de Pix logo depois do primeiro é a IA repetindo a ferramenta, não o cliente pedindo de novo
const INTERVALO_SEM_REPETIR_MS = 2 * 60_000

/** Manda as duas mensagens do Pix, uma de cada vez para chegarem na ordem. Lança se o envio falhar. */
export async function enviarMensagensDoPix(
  envio: WaConfig,
  telefone: string,
  pix: ConfigPix,
  pedido: PedidoDePix,
  gravar: (conteudo: string, waMessageId: string | null) => Promise<void> = async () => {},
): Promise<void> {
  for (const texto of mensagensDoPix(pix, pedido)) {
    const id = await sendMessage(envio, telefone, texto)
    await gravar(texto, id)
  }
}

const reais = (v: number) => `R$ ${v.toFixed(2).replace('.', ',')}`
const DEPOIS = 'Agora escreva só uma frase curta pedindo que ele mande o comprovante quando pagar. Não repita a chave, o código nem o valor, e não diga que o pagamento está confirmado.'

/** Ferramenta enviar_pix do agente. O valor vem da OS no sistema; a IA só informa o número dela. */
export async function enviarPix(args: {
  supabase: SupabaseClient
  filialId: string
  conversaId: string
  envio: WaConfig
  pix: ConfigPix
  numeroOs: string
  /** Conversa de teste: nada é enviado. */
  simulado: boolean
}): Promise<string> {
  const { supabase, filialId, conversaId, envio, pix } = args
  const numero = Number(String(args.numeroOs ?? '').replace(/\D/g, '')) || null

  const pedido: PedidoDePix = { valor: null, os: null }
  let observacao = ''
  if (numero) {
    const { data, error } = await supabase
      .from('ordens_servico')
      .select('numero, status, pago, valor_final, valor_orcamento, desconto')
      .eq('filial_id', filialId).eq('numero', numero).is('deleted_at', null).limit(1)
    if (error) return 'Não foi possível consultar a OS agora. Tente de novo sem o número da OS, para enviar só a chave.'
    const os = data?.[0]
    if (!os) return `Nenhuma OS com o número ${numero}. Confirme o número ou chame enviar_pix sem número, para enviar só a chave.`
    const { situacao, valor } = situacaoDaOsParaPix(os)
    if (situacao === 'paga') return `A OS ${numero} já consta como paga no sistema. Não envie Pix. Se o cliente disser que ainda deve algum valor, pergunte ao responsável.`
    if (situacao === 'encerrada') return `A OS ${numero} está entregue ou cancelada. Não envie Pix para ela; se o cliente insistir, pergunte ao responsável.`
    if (situacao === 'cobrar') { pedido.valor = valor; pedido.os = numero }
    else observacao = ` A OS ${numero} ainda não tem valor fechado no sistema, então foi só a chave: não informe valor; se o cliente perguntar quanto é, pergunte ao responsável.`
  }

  const oQueFoi = pedido.valor
    ? `o Pix de ${reais(pedido.valor)} da OS ${pedido.os}, com o valor já preenchido`
    : 'a chave Pix da loja, sem valor'
  if (args.simulado) return `Pix enviado ao cliente em mensagem separada (${oQueFoi}; titular ${pix.titular}).${observacao} ${DEPOIS}`

  const { data: conversa } = await supabase.from('wa_conversas').select('telefone').eq('id', conversaId).maybeSingle()
  const telefone = conversa?.telefone as string | undefined
  const naMao = `Informe você mesmo, em uma mensagem curta: chave Pix ${chaveParaOCliente(pix)}, titular ${pix.titular}.`
  if (!telefone) return `Não foi possível enviar o Pix em mensagem separada. ${naMao}`

  // A explicação leva a OS e o valor: é ela que distingue um pedido de Pix do outro
  const explicacao = mensagensDoPix(pix, pedido)[0]
  const { data: recente } = await supabase
    .from('wa_mensagens').select('id').eq('conversa_id', conversaId).eq('direcao', 'saida').eq('conteudo', explicacao)
    .gte('criado_em', new Date(Date.now() - INTERVALO_SEM_REPETIR_MS).toISOString()).limit(1)
  if (recente?.length) return `Este Pix acabou de ser enviado ao cliente. Não envie de novo.${observacao} ${DEPOIS}`

  try {
    await enviarMensagensDoPix(envio, telefone, pix, pedido, async (conteudo, waMessageId) => {
      await supabase.from('wa_mensagens').insert({ conversa_id: conversaId, direcao: 'saida', conteudo, wa_message_id: waMessageId })
    })
  } catch (e) {
    console.error('[WA pix] envio', e instanceof Error ? e.message : e)
    return `Não foi possível enviar o Pix em mensagem separada. ${naMao}`
  }
  return `Pix enviado ao cliente em mensagem separada (${oQueFoi}; titular ${pix.titular}).${observacao} ${DEPOIS}`
}
