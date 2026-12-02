// src/app/api/whatsapp/os-contato/route.ts
// Botão de WhatsApp da ordem de serviço, quando ele abre a caixa de entrada do OctaOS:
//   GET  → a loja tem o envio pelo WhatsApp configurado? (o menu decide entre a caixa de entrada e o aplicativo)
//   POST { osId, status }                → a conversa do cliente, se ele escreveu nas últimas 24 h e o aviso aprovado do status
//   POST { osId, status, enviar: true }  → envia o aviso aprovado do status
// Sempre com usuário logado, e a OS é lida pela sessão: a política de loja garante que ela é de quem pediu.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { buscarConfigEnvio } from '@/lib/whatsapp/config'
import { COLUNAS_ENVIO, configDeEnvio, variantesDeTelefone } from '@/lib/whatsapp/send'
import { janelaAberta } from '@/lib/whatsapp/janela'
import { clienteDeServico, enviarAvisoManual, previaDoAviso } from '@/lib/whatsapp/notify'
import { eventoDoStatus, type RespostaDoContato } from '@/lib/whatsapp/contatoDaOs'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Faça login no OctaOS.' }, { status: 401 })
  // Só a linha da loja do usuário chega aqui. Erro (banco sem as colunas) vale como não configurado.
  const { data, error } = await supabase.from('wa_config').select(COLUNAS_ENVIO).limit(1).maybeSingle()
  return NextResponse.json({ disponivel: !error && configDeEnvio(data) !== null })
}

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Faça login no OctaOS.' }, { status: 401 })

  const { osId, status, enviar } = await request.json().catch(() => ({})) as { osId?: string; status?: string; enviar?: boolean }
  if (!osId || typeof status !== 'string') return NextResponse.json({ error: 'Faltou dizer a ordem de serviço e o status.' }, { status: 400 })

  const { data: os } = await supabase.from('ordens_servico').select('id, filial_id, clientes(nome, telefone)').eq('id', osId).maybeSingle()
  if (!os) return NextResponse.json({ error: 'Ordem de serviço não encontrada.' }, { status: 404 })
  const cliente = (Array.isArray(os.clientes) ? os.clientes[0] : os.clientes) as { nome: string | null; telefone: string | null } | null
  const digitos = (cliente?.telefone ?? '').replace(/\D/g, '')
  if (digitos.length < 10) return NextResponse.json({ error: 'O cliente desta ordem de serviço não tem telefone no cadastro.' }, { status: 400 })
  const telefone = digitos.startsWith('55') && digitos.length >= 12 ? digitos : `55${digitos}`
  const filialId = os.filial_id as string
  const evento = eventoDoStatus(status)

  // Daqui em diante com a chave de serviço, como os avisos automáticos: a OS já foi conferida pela sessão
  const servico = clienteDeServico()
  if (!(await buscarConfigEnvio(servico, filialId))) {
    return NextResponse.json({ error: 'O WhatsApp não está configurado em Configurações → WhatsApp API.' }, { status: 409 })
  }

  if (enviar) {
    if (!evento) return NextResponse.json({ error: 'Este status não tem mensagem aprovada no WhatsApp.' }, { status: 400 })
    const r = await enviarAvisoManual(osId, evento)
    if (r.resultado === 'enviado') return NextResponse.json({ ok: true })
    const motivo = r.resultado === 'falhou' ? `O WhatsApp recusou o envio: ${r.erro}`.slice(0, 300) : 'Não foi possível enviar o aviso.'
    return NextResponse.json({ error: motivo }, { status: 502 })
  }

  const { data: conversa } = await servico
    .from('wa_conversas')
    .select('id, telefone, nome_contato, status, atualizado_em')
    .in('telefone', variantesDeTelefone(telefone))
    .eq('filial_id', filialId)
    .order('atualizado_em', { ascending: false })
    .limit(1)
    .maybeSingle()

  const resposta: RespostaDoContato = {
    conversa: (conversa as RespostaDoContato['conversa']) ?? null,
    cliente: { nome: cliente?.nome ?? null, telefone },
    // Sem conversa o cliente nunca escreveu para a loja: a janela está fechada
    janelaAberta: conversa ? await janelaAberta(servico, filialId, telefone) : false,
    aviso: evento ? await previaDoAviso(servico, osId, evento) : null,
  }
  return NextResponse.json(resposta)
}
