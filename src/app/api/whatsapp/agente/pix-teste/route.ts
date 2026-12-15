// src/app/api/whatsapp/agente/pix-teste/route.ts
// Teste do Pix do agente: manda para o WhatsApp do responsável as duas mensagens, com um valor
// de exemplo, para o dono ver como o cliente recebe antes de ligar. Exige login.
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { buscarConfigEnvio } from '@/lib/whatsapp/config'
import { lerConfigBot } from '@/lib/whatsapp/botRegras'
import { lerConfigPix, pixConfigurado } from '@/lib/whatsapp/pix'
import { enviarMensagensDoPix } from '@/lib/whatsapp/pixEnvio'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const VALOR_DE_EXEMPLO = 1

export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  // Testa o que está digitado na tela, mesmo antes de salvar
  const corpo = await req.json().catch(() => null) as { pix?: unknown } | null
  const pix = lerConfigPix(corpo?.pix)
  if (!pixConfigurado(pix)) return NextResponse.json({ error: 'Preencha a chave Pix (no formato do tipo escolhido) e o nome do titular.' }, { status: 400 })

  // A sessão só enxerga a configuração da própria loja; o destino é sempre o responsável cadastrado
  const { data: wa } = await supabase.from('wa_config').select('filial_id, bot_config').maybeSingle()
  const filialId = String(wa?.filial_id ?? '')
  const destino = lerConfigBot(wa?.bot_config).dono_telefone
  if (!filialId) return NextResponse.json({ error: 'Loja sem WhatsApp configurado.' }, { status: 400 })
  if (!destino) return NextResponse.json({ error: 'Cadastre e salve antes o "WhatsApp do responsável": é para ele que o teste é enviado.' }, { status: 400 })
  const envio = await buscarConfigEnvio(supabase, filialId)
  if (!envio) return NextResponse.json({ error: 'As credenciais do WhatsApp não estão completas.' }, { status: 400 })

  try {
    await enviarMensagensDoPix(envio, destino, pix, { valor: VALOR_DE_EXEMPLO, os: null })
  } catch (e) {
    return NextResponse.json({ error: (e instanceof Error ? e.message : String(e)).slice(0, 400) }, { status: 502 })
  }
  return NextResponse.json({ final: destino.slice(-4) })
}
