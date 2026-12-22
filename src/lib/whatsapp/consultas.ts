// src/lib/whatsapp/consultas.ts
// Consulta ao responsável: quando o agente não sabe responder, pergunta no
// WhatsApp do responsável, repassa a resposta ao cliente e guarda o que
// aprendeu para as próximas perguntas iguais.
import { SupabaseClient } from '@supabase/supabase-js'
import { sendMessage, sendMessageIds, sendTemplateIds, variantesDeTelefone, WaConfig } from './send'
import { ConfigBot, carregarConfigBot, liberarBot, mesmoTelefone, pausaEhManual } from './botRegras'
import { janelaAberta } from './janela'
import { janelaDeRetirada, lerHorarioDeRetirada, textoDoAvisoDeRetirada } from './recesso'
import { registrarNaConversa } from './notify'
import { interpretarMensagemDoResponsavel, redigirRespostaAoCliente } from './bot'
import { Citacao, MARCA_RESOLVIDA_POR_FORA, decidirAcao, textoDaConfirmacao, textoDaLista } from './consultaIntencao'
import {
  Comando, Memoria, Pendencia, lerComando, proximoNumero, textoDaConsulta, textoDasMemorias, textoDasPendencias,
  textoDoComandoInvalido, textoDosComandos,
} from './comandos'

/** Modelo aprovado usado quando o responsável não falou com a loja nas últimas 24h. */
export const MODELO_CONSULTA = 'consulta_interna'
export const TEXTO_MODELO_CONSULTA =
  'Consulta do atendimento. Cliente: {{1}}. Pergunta: {{2}}. Responda citando esta mensagem com a orientação para o cliente.'

const HORA_MS = 3_600_000
/** Uma consulta sem resposta sai da lista de pendentes 24 horas depois de aberta. */
const JANELA_PENDENTE_MS = 24 * HORA_MS
/**
 * Mensagem do agente que chegou ao responsável nos últimos segundos antes de ele enviar a dele não
 * conta como "a última que ele leu": ele já estava escrevendo quando ela chegou.
 */
const MARGEM_DE_LEITURA_MS = 5_000
const FALTA_O_SQL = 'Os comandos de consulta precisam do SQL supabase-whatsapp-comandos-migration.sql, que ainda não foi rodado. '
  + 'Enquanto isso, responda citando a mensagem da consulta. Não mandei nada a nenhum cliente.'

type Consulta = {
  id: string
  conversa_id: string
  assunto: string
  pergunta: string
  status: 'aberta' | 'respondida' | 'expirada'
  ids_mensagem: string[] | null
  criado_em: string
  /** Número fixo que o responsável vê nas mensagens; ausente enquanto a coluna não existir no banco. */
  numero?: number | null
}

const comDDI = (telefone: string) => (telefone.startsWith('55') && telefone.length >= 12 ? telefone : `55${telefone}`)

const formatarTelefone = (digitos: string) => {
  const d = digitos.replace(/^55/, '')
  return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : digitos
}

const umaLinha = (texto: string, limite: number) => {
  const t = texto.replace(/\s+/g, ' ').trim()
  return t.length > limite ? `${t.slice(0, limite - 1)}…` : t
}

async function clienteDaConversa(supabase: SupabaseClient, conversaId: string) {
  const { data } = await supabase.from('wa_conversas').select('telefone, nome_contato').eq('id', conversaId).maybeSingle()
  const telefone = (data?.telefone as string | undefined) ?? ''
  const nome = (data?.nome_contato as string | null | undefined) ?? null
  return { telefone, nome, rotulo: nome ? `${nome} ${formatarTelefone(telefone)}` : formatarTelefone(telefone) }
}

async function avisarResponsavel(
  supabase: SupabaseClient, filialId: string, envio: WaConfig, dono: string, texto: string
): Promise<void> {
  const id = await sendMessage(envio, dono, texto)
  await registrarNaConversa(supabase, filialId, dono, null, texto, id)
}

// ── Número fixo das consultas ─────────────────────────────────────────────
/** Maior número usado nas consultas das últimas 24 horas (lista vazia se não houve nenhuma); null se a coluna não existe. */
async function numerosRecentes(supabase: SupabaseClient, filialId: string): Promise<number[] | null> {
  const { data, error } = await supabase
    .from('wa_consultas')
    .select('numero')
    .eq('filial_id', filialId)
    .gte('criado_em', new Date(Date.now() - JANELA_PENDENTE_MS).toISOString())
    .not('numero', 'is', null)
    .order('numero', { ascending: false })
    .limit(1)
  if (error) return null
  return (data ?? []).map(l => Number(l.numero)).filter(n => Number.isInteger(n) && n > 0)
}

/**
 * Consultas que ainda esperam o responsável (abertas ou com prazo vencido, das últimas 24 horas), da
 * mais nova para a mais antiga. `fixos` diz se elas têm número fixo; sem a coluna no banco, não têm.
 */
async function consultasPendentes(
  supabase: SupabaseClient, filialId: string
): Promise<{ pendentes: Consulta[]; fixos: boolean } | null> {
  // select('*') de propósito: funciona com e sem a coluna numero
  const { data, error } = await supabase
    .from('wa_consultas')
    .select('*')
    .eq('filial_id', filialId)
    .in('status', ['aberta', 'expirada'])
    .gte('criado_em', new Date(Date.now() - JANELA_PENDENTE_MS).toISOString())
    .order('criado_em', { ascending: false })
  if (error) return null
  const pendentes = (data ?? []) as Consulta[]
  const fixos = pendentes.length > 0 && 'numero' in pendentes[0]
  if (fixos) await garantirNumeros(supabase, filialId, pendentes)
  return { pendentes, fixos }
}

/**
 * Dá número às pendentes que ficaram sem (abertas antes do SQL). Número repetido não é trocado aqui: a
 * mensagem que o responsável leu traz o número antigo; o comando recusa o número ambíguo.
 */
async function garantirNumeros(supabase: SupabaseClient, filialId: string, pendentes: Consulta[]): Promise<void> {
  const semNumero = [...pendentes].reverse().filter(c => typeof c.numero !== 'number')
  if (semNumero.length === 0) return
  const usados = pendentes.map(c => c.numero).filter((n): n is number => typeof n === 'number')
  let proximo = proximoNumero([...((await numerosRecentes(supabase, filialId)) ?? []), ...usados])
  for (const c of semNumero) {
    const { error } = await supabase.from('wa_consultas').update({ numero: proximo }).eq('id', c.id)
    if (error) console.error('[WA consulta] numerar', error.message)
    c.numero = proximo++
  }
}

const rotulosDe = (pendentes: Consulta[], fixos: boolean) =>
  pendentes.map((c, i) => (fixos && typeof c.numero === 'number' ? c.numero : i + 1))

/**
 * Posição, entre as pendentes, da consulta cuja mensagem (a consulta ou o lembrete de prazo) foi a
 * última que o agente mandou ao responsável antes de `antesDe`; null se a última foi outra coisa.
 */
async function consultaDaUltimaMensagem(
  supabase: SupabaseClient, filialId: string, dono: string, pendentes: Consulta[], antesDe: Date
): Promise<number | null> {
  const { data: conversa } = await supabase
    .from('wa_conversas').select('id')
    .in('telefone', variantesDeTelefone(dono)).eq('filial_id', filialId)
    .order('atualizado_em', { ascending: false }).limit(1).maybeSingle()
  if (!conversa) return null
  const { data: ultima } = await supabase
    .from('wa_mensagens').select('wa_message_id')
    .eq('conversa_id', conversa.id).eq('direcao', 'saida').lt('criado_em', antesDe.toISOString())
    .order('criado_em', { ascending: false }).limit(1).maybeSingle()
  const id = ultima?.wa_message_id as string | null | undefined
  if (!id) return null
  const posicao = pendentes.findIndex(c => (c.ids_mensagem ?? []).includes(id))
  return posicao >= 0 ? posicao : null
}

/**
 * Ferramenta do agente: avisa o responsável de que um aparelho vai voltar à
 * loja para garantia. É só um aviso: não abre consulta nem espera resposta.
 */
export async function avisarGarantia(args: {
  supabase: SupabaseClient
  filialId: string
  conversaId: string
  envio: WaConfig
  resumo: string
}): Promise<string> {
  const { supabase, filialId, conversaId, envio } = args
  const resumo = args.resumo.trim().slice(0, 900)
  if (!resumo) return 'Informe o resumo do caso: aparelho, OS (se houver) e o problema relatado.'

  const config = await carregarConfigBot(supabase, filialId)
  if (!config?.dono_telefone) return 'Não há responsável configurado para receber o aviso. Continue orientando o cliente a levar o aparelho à loja.'
  const dono = comDDI(config.dono_telefone)

  const cliente = await clienteDaConversa(supabase, conversaId)
  const texto = `🛡️ Garantia a caminho\nCliente: ${cliente.rotulo}\n\n${resumo}\n\nJá orientei o cliente a trazer o aparelho o quanto antes. Não precisa responder.`
  try {
    // Fora da janela de 24h só sai modelo aprovado: o aviso vai no corpo do modelo de consulta
    const ids = (await janelaAberta(supabase, filialId, dono))
      ? await sendMessageIds(envio, dono, texto)
      : await sendTemplateIds(envio, dono, MODELO_CONSULTA, [umaLinha(cliente.rotulo, 80), umaLinha(`AVISO DE GARANTIA, não precisa responder. ${resumo}`, 800)])
    try { await registrarNaConversa(supabase, filialId, dono, null, texto, ids[0] ?? null) } catch { /* histórico não é crítico */ }
  } catch (e) {
    console.error('[WA garantia] aviso ao responsável', e instanceof Error ? e.message : e)
    return 'Não foi possível avisar o técnico agora. Continue orientando o cliente a levar o aparelho à loja o quanto antes.'
  }
  return 'Técnico avisado. Não avise de novo sobre este mesmo caso. Continue a conversa com o cliente.'
}

/**
 * Ferramenta do agente durante o recesso: registra a retirada que o cliente marcou
 * para o dia combinado, avisando o responsável pelo WhatsApp. É só um aviso.
 */
export async function avisarRetirada(args: {
  supabase: SupabaseClient
  filialId: string
  conversaId: string
  envio: WaConfig
  horario: string
  resumo: string
  agora?: Date
}): Promise<string> {
  const { supabase, filialId, conversaId, envio } = args
  const agora = args.agora ?? new Date()
  const janela = janelaDeRetirada(filialId, agora)
  const horario = lerHorarioDeRetirada(filialId, agora, args.horario)
  if (!janela) return 'Não há retirada com agendamento neste período. Não confirme horário ao cliente.'
  if (!horario) return `Horário fora da janela ou ilegível. A retirada é na ${janela.dia}, entre ${janela.das} e ${janela.ate}. Peça ao cliente um horário dentro dessa janela e chame de novo, informando só o horário (por exemplo "10h30").`
  const resumo = args.resumo.trim().slice(0, 600)
  if (!resumo) return 'Informe o resumo: nome do cliente, aparelho e número da OS (se localizou).'

  const config = await carregarConfigBot(supabase, filialId)
  const falhou = 'Não foi possível registrar o agendamento agora. Não confirme o horário: diga ao cliente que você vai confirmar e use perguntar_ao_responsavel para pedir a confirmação da retirada.'
  if (!config?.dono_telefone) return falhou
  const dono = comDDI(config.dono_telefone)

  const cliente = await clienteDaConversa(supabase, conversaId)
  const texto = textoDoAvisoDeRetirada(filialId, agora, { horario, cliente: cliente.rotulo, resumo })
  try {
    // Fora da janela de 24h só sai modelo aprovado: o aviso vai no corpo do modelo de consulta
    const ids = (await janelaAberta(supabase, filialId, dono))
      ? await sendMessageIds(envio, dono, texto)
      : await sendTemplateIds(envio, dono, MODELO_CONSULTA, [umaLinha(cliente.rotulo, 80), umaLinha(`RETIRADA AGENDADA, não precisa responder. ${janela.dia}, às ${horario}. ${resumo}`, 800)])
    try { await registrarNaConversa(supabase, filialId, dono, null, texto, ids[0] ?? null) } catch { /* histórico não é crítico */ }
  } catch (e) {
    console.error('[WA retirada] aviso ao responsável', e instanceof Error ? e.message : e)
    return falhou
  }
  return `Retirada registrada e responsável avisado: ${janela.dia}, às ${horario}. Confirme esse dia e horário ao cliente em uma frase. Não agende de novo para este cliente.`
}

/**
 * Ferramenta do agente: manda a pergunta ao responsável. Devolve o texto que
 * orienta o agente sobre o que dizer ao cliente em seguida.
 */
export async function abrirConsulta(args: {
  supabase: SupabaseClient
  filialId: string
  conversaId: string
  envio: WaConfig
  assunto: string
  pergunta: string
}): Promise<string> {
  const { supabase, filialId, conversaId, envio } = args
  const assunto = umaLinha(args.assunto, 140)
  const pergunta = args.pergunta.trim()
  if (!assunto || !pergunta) return 'Informe o assunto e a pergunta para consultar o responsável.'

  const config = await carregarConfigBot(supabase, filialId)
  if (!config?.dono_telefone) {
    return 'Não há responsável configurado para consultas. Se não souber responder com segurança, responda apenas com [HUMANO].'
  }
  const dono = comDDI(config.dono_telefone)

  const { data: aberta, error: erroLeitura } = await supabase
    .from('wa_consultas')
    .select('id')
    .eq('conversa_id', conversaId)
    .eq('status', 'aberta')
    .limit(1)
    .maybeSingle()
  if (erroLeitura) return 'As consultas ao responsável não estão disponíveis. Se não souber responder, responda apenas com [HUMANO].'
  if (aberta) return 'Já existe uma consulta aberta para este cliente. Diga a ele que você ainda está aguardando a confirmação do técnico.'

  const cliente = await clienteDaConversa(supabase, conversaId)
  const linha: Record<string, unknown> = {
    filial_id: filialId,
    conversa_id: conversaId,
    assunto,
    pergunta,
    expira_em: new Date(Date.now() + config.consulta_timeout_min * 60_000).toISOString(),
  }
  // Número fixo: é por ele que o responsável responde (.consulta7 ...). A consulta é gravada antes de a
  // mensagem sair, para o número que ele vai ler já estar garantido. Sem a coluna no banco, segue sem número.
  const reserva = await reservarNumero(supabase, filialId, linha)
  const numero = reserva?.numero ?? null
  const texto = numero
    ? `🔧 Consulta ${numero} do atendimento\nCliente: ${cliente.rotulo}\n\n${pergunta}\n\nPara responder, cite esta mensagem ou mande: .consulta${numero} sua resposta`
    : `🔧 Consulta do atendimento\nCliente: ${cliente.rotulo}\n\n${pergunta}\n\nResponda citando esta mensagem; eu repasso ao cliente.`

  let ids: string[]
  try {
    ids = (await janelaAberta(supabase, filialId, dono))
      ? await sendMessageIds(envio, dono, texto)
      : await sendTemplateIds(envio, dono, MODELO_CONSULTA, [umaLinha(cliente.rotulo, 80), umaLinha(numero ? `(Consulta ${numero}) ${pergunta}` : pergunta, 800)])
  } catch (e) {
    console.error('[WA consulta] envio ao responsável', e instanceof Error ? e.message : e)
    // A consulta reservada não chegou a ninguém: sai, para não ficar pendente sem o responsável saber dela
    if (reserva) await supabase.from('wa_consultas').delete().eq('id', reserva.id).eq('status', 'aberta')
    return 'Não foi possível falar com o responsável agora. Responda apenas com [HUMANO].'
  }

  const { error } = reserva
    ? await supabase.from('wa_consultas').update({ ids_mensagem: ids }).eq('id', reserva.id)
    : await supabase.from('wa_consultas').insert({ ...linha, ids_mensagem: ids })
  if (error) console.error('[WA consulta] gravar', error.message)
  try { await registrarNaConversa(supabase, filialId, dono, null, texto, ids[0] ?? null) } catch { /* histórico não é crítico */ }

  return 'Consulta enviada ao responsável. Diga ao cliente, em uma frase, que você está confirmando com o técnico e retorna em instantes. Não informe valores nem prazos antes da resposta.'
}

/**
 * Grava a consulta já com o número e confere que nenhuma outra das últimas 24 horas ficou com o mesmo
 * (duas abertas no mesmo instante leem o mesmo "próximo número"): quem gravou depois troca o seu.
 * Devolve null quando a coluna numero não existe ou a gravação falhou (quem chama grava a consulta sem
 * número, como antes); devolve numero null se a consulta foi gravada mas o número não pôde ser garantido.
 */
async function reservarNumero(
  supabase: SupabaseClient, filialId: string, linha: Record<string, unknown>
): Promise<{ id: string; numero: number | null } | null> {
  const recentes = await numerosRecentes(supabase, filialId)
  if (!recentes) return null
  let numero = proximoNumero(recentes)
  const { data: gravada, error } = await supabase.from('wa_consultas').insert({ ...linha, ids_mensagem: [], numero }).select('id').single()
  if (error || !gravada) { console.error('[WA consulta] reservar número', error?.message); return null }
  const id = gravada.id as string

  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const { data: iguais, error: erroIguais } = await supabase
      .from('wa_consultas').select('id')
      .eq('filial_id', filialId).eq('numero', numero)
      .gte('criado_em', new Date(Date.now() - JANELA_PENDENTE_MS).toISOString())
      .order('criado_em', { ascending: true }).order('id', { ascending: true })
    // A mais antiga fica com o número; as outras pegam o seguinte e conferem de novo
    if (!erroIguais && (iguais ?? [])[0]?.id === id) return { id, numero }
    numero = proximoNumero([...((await numerosRecentes(supabase, filialId)) ?? []), numero])
    const { error: erroTroca } = await supabase.from('wa_consultas').update({ numero }).eq('id', id)
    if (erroTroca) break
  }
  // Não deu para garantir um número só dela: fica sem número (a resposta vem por citação)
  console.error('[WA consulta] número não garantido; consulta segue sem número')
  await supabase.from('wa_consultas').update({ numero: null }).eq('id', id)
  return { id, numero: null }
}

// ── Memória ───────────────────────────────────────────────────────────────
const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const IGNORADAS = new Set(['de', 'da', 'do', 'das', 'dos', 'para', 'por', 'com', 'sem', 'que', 'uma', 'um', 'the', 'troca', 'trocar', 'valor', 'preco', 'quanto', 'custa', 'orcamento'])
const palavrasDe = (texto: string) =>
  [...new Set(semAcento(texto).toLowerCase().split(/[^a-z0-9]+/).filter(p => p.length >= 2 && !IGNORADAS.has(p)))]

/** Ferramenta do agente: respostas válidas do responsável sobre assunto parecido, as mais recentes primeiro. */
export async function buscarConhecimento(supabase: SupabaseClient, filialId: string, assunto: string): Promise<string> {
  const procuradas = palavrasDe(assunto)
  if (procuradas.length === 0) return 'Descreva o serviço e o modelo do aparelho para procurar.'

  const { data, error } = await supabase
    .from('wa_conhecimento')
    .select('assunto, resposta, criado_em, valido_ate')
    .eq('filial_id', filialId)
    .order('criado_em', { ascending: false })
    .limit(300)
  if (error) return 'Nenhuma resposta anterior disponível.'

  const agora = Date.now()
  const achadas = (data ?? [])
    .filter(c => !c.valido_ate || new Date(c.valido_ate as string).getTime() > agora)
    .map(c => {
      const palavras = new Set(palavrasDe(c.assunto as string))
      return { c, iguais: procuradas.filter(p => palavras.has(p)).length }
    })
    // Pelo menos metade das palavras procuradas, e nunca uma só coincidência solta
    .filter(x => x.iguais >= Math.max(2, Math.ceil(procuradas.length / 2)) || (procuradas.length === 1 && x.iguais === 1))
    .sort((a, b) => b.iguais - a.iguais)
    .slice(0, 5)

  if (achadas.length === 0) return 'Nenhuma resposta anterior do responsável sobre isso.'
  return 'Respostas anteriores do responsável (use só se forem do mesmo serviço e do mesmo modelo de aparelho):\n' +
    achadas.map(({ c }) => `- ${new Date(c.criado_em as string).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} | ${c.assunto}: ${c.resposta}`).join('\n')
}

// ── Resposta do responsável ───────────────────────────────────────────────
/**
 * Chamado para toda mensagem de texto recebida. Se ela vier do responsável e for um comando (.pendencias,
 * .consulta7 ...) ou houver consulta pendente, é tratada aqui e a função devolve true (a mensagem não
 * segue para o atendimento normal).
 *
 * A consulta que recebe a resposta é escolhida só pela citação, pelo comando ou pela última mensagem
 * que o agente mandou a ele (ver consultaIntencao.ts). Na dúvida nada é enviado e ele recebe a lista.
 */
export async function tratarRespostaDoResponsavel(args: {
  supabase: SupabaseClient
  filialId: string
  envio: WaConfig
  remetente: string
  texto: string
  /** Id da mensagem citada na resposta, quando o responsável respondeu citando. */
  citada?: string | null
  /** Quando a mensagem dele chegou; serve para saber qual foi a última do agente que ele leu. */
  recebidaEm?: Date
  /** Registro do que foi decidido, sem dados do cliente (aparece em Configurações → Chatbot → Testar agente). */
  rastro?: (mensagem: string) => Promise<void>
}): Promise<boolean> {
  const { supabase, filialId, envio, remetente } = args
  const config = await carregarConfigBot(supabase, filialId)
  if (!config?.dono_telefone || !mesmoTelefone(remetente, config.dono_telefone)) return false
  const rastro = async (mensagem: string) => { try { await args.rastro?.(mensagem) } catch { /* registro não é crítico */ } }
  const texto = args.texto.trim()

  // Comando vem antes de tudo e vale mesmo sem consulta pendente
  const comando = lerComando(texto)
  if (comando) {
    await rastro(`responsável mandou o comando "${comando.tipo}"`)
    await executarComando({ supabase, filialId, envio, config, remetente }, comando)
    return true
  }

  const lidas = await consultasPendentes(supabase, filialId)
  // Sem consulta pendente, o responsável é um contato comum (ele também testa o atendimento)
  if (!lidas || lidas.pendentes.length === 0) return false
  const { pendentes, fixos } = lidas
  const rotulos = rotulosDe(pendentes, fixos)

  let citada: Citacao = null
  if (args.citada) {
    const posicao = pendentes.findIndex(c => (c.ids_mensagem ?? []).includes(args.citada as string))
    citada = posicao >= 0 ? posicao : 'outra'
  }
  const antesDe = new Date((args.recebidaEm ?? new Date()).getTime() - MARGEM_DE_LEITURA_MS)
  const [clientes, ultima] = await Promise.all([
    Promise.all(pendentes.map(c => clienteDaConversa(supabase, c.conversa_id))),
    citada === null ? consultaDaUltimaMensagem(supabase, filialId, remetente, pendentes, antesDe) : Promise.resolve(null),
  ])
  const linhas = pendentes.map((c, i) => `${rotulos[i]}) ${clientes[i].rotulo}: ${c.assunto}`)

  // A IA lê só a intenção (resposta para repassar, "já resolvi por fora" ou dúvida); quem recebe não é ela que escolhe
  const interpretacao = citada === 'outra' ? null : await interpretarMensagemDoResponsavel({
    configBot: config, texto, citada, rotulos,
    pendentes: pendentes.map((c, i) => ({
      cliente: clientes[i].nome ?? `telefone final ${clientes[i].telefone.slice(-4)}`, assunto: c.assunto, pergunta: c.pergunta,
    })),
  })
  const acao = decidirAcao({ texto, citada, ultima, noPrazo: pendentes.map(c => c.status === 'aberta'), interpretacao })
  const comoEscolheu = citada === 'outra' ? 'citou mensagem que não é de consulta em aberto'
    : citada !== null ? `citou a consulta ${rotulos[citada]}`
    : ultima !== null ? `sem citação; a última mensagem do agente era da consulta ${rotulos[ultima]}`
    : 'sem citação; a última mensagem do agente não era de consulta'
  await rastro(`mensagem do responsável com ${pendentes.length} consulta(s) pendente(s): ${comoEscolheu}; IA: ${interpretacao?.intencao ?? 'sem leitura'}; ação: ${acao.tipo}${acao.tipo === 'responder' ? ` a consulta ${rotulos[acao.indice]}` : acao.tipo === 'listar' ? ` (${acao.motivo})` : ''}`)

  if (acao.tipo === 'listar') {
    await avisarResponsavel(supabase, filialId, envio, remetente, textoDaLista(linhas, acao.motivo, fixos ? rotulos[0] : null))
    return true
  }

  if (acao.tipo === 'resolver') {
    await fecharEAvisar({ supabase, filialId, envio, remetente }, acao.indices.map(i => ({ consulta: pendentes[i], linha: linhas[i] })))
    return true
  }

  const consulta = pendentes[acao.indice]
  try {
    await responderConsulta(supabase, filialId, envio, config, consulta, acao.texto, remetente, false)
  } catch (e) {
    console.error('[WA consulta] repassar resposta', e)
    await avisarResponsavel(supabase, filialId, envio, remetente,
      `Não consegui repassar sua resposta sobre "${consulta.assunto}". Responda o cliente direto pelo WhatsApp da loja.`).catch(() => {})
  }
  return true
}

type ContextoDoResponsavel = { supabase: SupabaseClient; filialId: string; envio: WaConfig; remetente: string }

/** Fecha consultas sem mandar nada ao cliente e confirma ao responsável quais saíram da lista. */
async function fecharEAvisar(ctx: ContextoDoResponsavel, itens: { consulta: Consulta; linha: string }[]): Promise<void> {
  const { supabase, filialId, envio, remetente } = ctx
  try {
    const fechadas: string[] = []
    for (const item of itens) if (await fecharSemResponder(supabase, item.consulta)) fechadas.push(item.linha)
    await avisarResponsavel(supabase, filialId, envio, remetente,
      fechadas.length ? textoDaConfirmacao(fechadas) : 'Essas consultas já estavam fechadas. Não mandei nada ao cliente.')
  } catch (e) {
    console.error('[WA consulta] fechar sem responder', e)
    await avisarResponsavel(supabase, filialId, envio, remetente,
      'Não consegui tirar a consulta da lista. Ela sai sozinha 24 horas depois de aberta.').catch(() => {})
  }
}

// ── Comandos do responsável ───────────────────────────────────────────────
type LinhaDeMemoria = { id: string; assunto: string; resposta: string; consulta_id: string | null }

/** O que o responsável mandou guardar para sempre (conhecimento sem validade), do mais antigo para o mais novo. */
export async function carregarMemorias(supabase: SupabaseClient, filialId: string): Promise<(Memoria & { id: string })[]> {
  const { data, error } = await supabase
    .from('wa_conhecimento')
    .select('id, assunto, resposta, consulta_id')
    .eq('filial_id', filialId)
    .is('valido_ate', null)
    .order('criado_em', { ascending: true })
    .limit(100)
  if (error) { console.error('[WA memória] ler', error.message); return [] }
  return ((data ?? []) as LinhaDeMemoria[]).map(m => ({ id: m.id, assunto: m.assunto, resposta: m.resposta, daConsulta: !!m.consulta_id }))
}

async function executarComando(ctx: ContextoDoResponsavel & { config: ConfigBot }, comando: Comando): Promise<void> {
  const { supabase, filialId, envio, remetente, config } = ctx
  const avisar = (texto: string) => avisarResponsavel(supabase, filialId, envio, remetente, texto)
  try {
    if (comando.tipo === 'invalido') return await avisar(textoDoComandoInvalido(comando.motivo))
    if (comando.tipo === 'comandos') return await avisar(textoDosComandos())

    if (comando.tipo === 'memorias') return await avisar(textoDasMemorias(await carregarMemorias(supabase, filialId)))
    if (comando.tipo === 'memoria') {
      const resposta = comando.texto.slice(0, 1500)
      const { error } = await supabase.from('wa_conhecimento').insert({
        filial_id: filialId, assunto: umaLinha(resposta, 140), resposta, consulta_id: null, valido_ate: null,
      })
      if (error) console.error('[WA memória] gravar', error.message)
      return await avisar(error
        ? 'Não consegui guardar. Se o SQL supabase-whatsapp-comandos-migration.sql ainda não foi rodado, rode e mande de novo.'
        : `🧠 Guardei para sempre:\n"${resposta}"\n\n.memorias mostra a lista e .esquecer apaga.`)
    }
    if (comando.tipo === 'esquecer') {
      const memorias = await carregarMemorias(supabase, filialId)
      const memoria = memorias[comando.numero - 1]
      if (!memoria) return await avisar(`Não achei a memória ${comando.numero}.\n\n${textoDasMemorias(memorias)}`)
      // Não apaga a linha: só deixa de valer, e continua no histórico de Configurações → Chatbot
      const { error } = await supabase.from('wa_conhecimento').update({ valido_ate: new Date().toISOString() }).eq('id', memoria.id)
      if (error) throw new Error(error.message)
      return await avisar(`Esqueci:\n"${memoria.daConsulta ? `${memoria.assunto}: ` : ''}${memoria.resposta}"`)
    }

    // Daqui para baixo: comandos sobre consultas
    const lidas = await consultasPendentes(supabase, filialId)
    if (!lidas) return await avisar('Não consegui ler as consultas agora. Tente de novo em instantes. Não mandei nada a nenhum cliente.')
    const { pendentes, fixos } = lidas
    if (pendentes.length > 0 && !fixos) return await avisar(FALTA_O_SQL)

    const clientes = await Promise.all(pendentes.map(c => clienteDaConversa(supabase, c.conversa_id)))
    const agora = Date.now()
    const pendencia = (i: number): Pendencia => ({
      numero: pendentes[i].numero as number, cliente: clientes[i].rotulo, assunto: pendentes[i].assunto, pergunta: pendentes[i].pergunta,
      minutos: (agora - new Date(pendentes[i].criado_em).getTime()) / 60_000, vencida: pendentes[i].status === 'expirada',
    })
    // Na lista, da mais antiga para a mais nova (números em ordem)
    const lista = () => textoDasPendencias(pendentes.map((_, i) => pendencia(i)).sort((a, b) => a.numero - b.numero))
    if (comando.tipo === 'pendencias') return await avisar(lista())

    const i = pendentes.findIndex(c => c.numero === comando.numero)
    if (pendentes.filter(c => c.numero === comando.numero).length > 1) {
      return await avisar(`Há mais de uma consulta em aberto com o número ${comando.numero}. Responda citando a mensagem da consulta. Não mandei nada a nenhum cliente.`)
    }
    if (i < 0) {
      return await avisar(`Não achei a consulta ${comando.numero} em aberto: ela pode já ter sido respondida, ou saiu da lista 24 horas depois de aberta. `
        + `Não mandei nada a nenhum cliente.\n\n${lista()}`)
    }
    if (comando.tipo === 'ver') return await avisar(textoDaConsulta(pendencia(i)))
    if (comando.tipo === 'cancelar') {
      return await fecharEAvisar(ctx, [{ consulta: pendentes[i], linha: `${comando.numero}) ${clientes[i].rotulo}: ${pendentes[i].assunto}` }])
    }
    await responderConsulta(supabase, filialId, envio, config, pendentes[i], comando.texto, remetente, comando.memoria)
  } catch (e) {
    console.error('[WA comando]', comando.tipo, e)
    await avisar('Não consegui executar o comando. Confira no WhatsApp da loja se o cliente recebeu alguma coisa antes de mandar de novo.').catch(() => {})
  }
}

/**
 * O responsável avisou que já tratou do assunto por fora: a consulta fecha sem mensagem ao cliente e
 * sem virar conhecimento (a frase dele não responde a pergunta). Devolve false se outra execução já a fechou.
 */
async function fecharSemResponder(supabase: SupabaseClient, consulta: Consulta): Promise<boolean> {
  const { data, error } = await supabase.from('wa_consultas')
    .update({ status: 'respondida', resposta: MARCA_RESOLVIDA_POR_FORA, respondido_em: new Date().toISOString() })
    .eq('id', consulta.id).in('status', ['aberta', 'expirada']).select('id')
  if (error) throw new Error(error.message)
  if (!data?.length) return false

  // O prazo vencido deixou a conversa pendente no Inbox: ela volta para o agente.
  // Pausa ligada pelo botão é decisão de quem atende e continua valendo.
  if (consulta.status === 'expirada') {
    const { data: conversa } = await supabase.from('wa_conversas').select('status, bot_pausado_ate').eq('id', consulta.conversa_id).maybeSingle()
    if (conversa?.status === 'humano' && !pausaEhManual(conversa.bot_pausado_ate as string | null)) {
      await supabase.from('wa_conversas').update({ status: 'bot' }).eq('id', consulta.conversa_id)
    }
  }
  return true
}

/**
 * Repassa a resposta ao cliente da consulta. Com `permanente`, a resposta fica guardada para sempre
 * (entra no prompt do agente) em vez de valer pelo prazo normal do conhecimento.
 */
async function responderConsulta(
  supabase: SupabaseClient, filialId: string, envio: WaConfig, config: ConfigBot,
  consulta: Consulta, resposta: string, dono: string, permanente: boolean
): Promise<void> {
  const agora = new Date()
  // Só segue quem de fato fechou a consulta: ela não é respondida duas vezes
  const { data: fechada, error: erroFechar } = await supabase.from('wa_consultas')
    .update({ status: 'respondida', resposta, respondido_em: agora.toISOString() })
    .eq('id', consulta.id).in('status', ['aberta', 'expirada']).select('id')
  if (erroFechar) throw new Error(erroFechar.message)
  if (!fechada?.length) {
    await avisarResponsavel(supabase, filialId, envio, dono, `A consulta sobre "${consulta.assunto}" já estava fechada. Não mandei nada ao cliente.`)
    return
  }

  const { error: erroMemoria } = await supabase.from('wa_conhecimento').insert({
    filial_id: filialId,
    assunto: consulta.assunto,
    resposta,
    consulta_id: consulta.id,
    valido_ate: permanente ? null : new Date(agora.getTime() + config.conhecimento_validade_dias * 24 * HORA_MS).toISOString(),
  })
  if (erroMemoria) console.error('[WA consulta] memória', erroMemoria.message)

  const cliente = await clienteDaConversa(supabase, consulta.conversa_id)
  const mensagem = await redigirRespostaAoCliente({
    supabase, filialId, conversaId: consulta.conversa_id, assunto: consulta.assunto, respostaDoResponsavel: resposta,
  })

  const id = await sendMessage(envio, cliente.telefone, mensagem)
  await supabase.from('wa_mensagens').insert({ conversa_id: consulta.conversa_id, direcao: 'saida', conteudo: mensagem, wa_message_id: id })
  // A conversa pode ter sido marcada como pendente quando o prazo venceu: o agente retoma
  await liberarBot(supabase, consulta.conversa_id)
  await supabase.from('wa_conversas').update({ status: 'bot', atualizado_em: agora.toISOString() }).eq('id', consulta.conversa_id)

  const sobreAMemoria = !permanente ? ''
    : erroMemoria ? '\n\nNão consegui guardar essa resposta para sempre. Se o SQL supabase-whatsapp-comandos-migration.sql ainda não foi rodado, rode e mande: .memoria seguido do texto.'
    : `\n\n🧠 Guardei para sempre e não pergunto mais sobre isso:\n"${consulta.assunto}: ${resposta}"\n.memorias mostra a lista e .esquecer apaga.`
  const qual = typeof consulta.numero === 'number' ? ` (consulta ${consulta.numero})` : ''
  await avisarResponsavel(supabase, filialId, envio, dono, `✅ Respondi ${cliente.rotulo}${qual}:\n"${mensagem}"${sobreAMemoria}`)
}

// ── Prazo ─────────────────────────────────────────────────────────────────
/**
 * Consultas sem resposta dentro do prazo: o cliente recebe um aviso, a conversa
 * fica pendente no Inbox e o responsável é lembrado. Roda a cada evento do
 * webhook, porque não há agendador de minutos disponível.
 */
export async function expirarConsultas(supabase: SupabaseClient, filialId: string, envio: WaConfig): Promise<void> {
  const { data, error } = await supabase
    .from('wa_consultas')
    .select('*')
    .eq('filial_id', filialId)
    .eq('status', 'aberta')
    .lte('expira_em', new Date().toISOString())
    .limit(10)
  if (error || !data?.length) return

  const config = await carregarConfigBot(supabase, filialId)
  for (const c of data) {
    // Marca antes de avisar e só segue se esta execução foi quem marcou: dois eventos simultâneos não avisam em dobro
    const { data: marcada } = await supabase.from('wa_consultas')
      .update({ status: 'expirada' }).eq('id', c.id).eq('status', 'aberta').select('id')
    if (!marcada?.length) continue

    try {
      const cliente = await clienteDaConversa(supabase, c.conversa_id as string)
      const aviso = 'Ainda estou aguardando a confirmação do técnico. Assim que tiver o retorno, aviso você por aqui.'
      const id = await sendMessage(envio, cliente.telefone, aviso)
      await supabase.from('wa_mensagens').insert({ conversa_id: c.conversa_id, direcao: 'saida', conteudo: aviso, wa_message_id: id })
      await supabase.from('wa_conversas').update({ status: 'humano' }).eq('id', c.conversa_id)
      if (config?.dono_telefone) {
        const dono = comDDI(config.dono_telefone)
        const numero = typeof c.numero === 'number' ? (c.numero as number) : null
        const lembrete = numero
          ? `⏰ Consulta ${numero} sem resposta: ${cliente.rotulo}, ${c.assunto}. Avisei o cliente que ainda estou confirmando. Para responder, cite esta mensagem ou mande: .consulta${numero} sua resposta\nSe já resolveu por fora: .consulta${numero} .cancelar`
          : `⏰ Consulta sem resposta: ${cliente.rotulo}, ${c.assunto}. Avisei o cliente que ainda estou confirmando. Você ainda pode responder citando esta mensagem ou a consulta. Se já resolveu por fora, me avise que eu tiro da lista.`
        const ids = await sendMessageIds(envio, dono, lembrete)
        // Citar o lembrete vale tanto quanto citar a consulta
        if (ids.length) {
          const { error: erroIds } = await supabase.from('wa_consultas')
            .update({ ids_mensagem: [...((c.ids_mensagem as string[] | null) ?? []), ...ids] }).eq('id', c.id)
          if (erroIds) console.error('[WA consulta] guardar id do lembrete', erroIds.message)
        }
        try { await registrarNaConversa(supabase, filialId, dono, null, lembrete, ids[0] ?? null) } catch { /* histórico não é crítico */ }
      }
    } catch (e) {
      console.error('[WA consulta] prazo vencido', e)
    }
  }
}
