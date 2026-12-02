// src/lib/whatsapp/avisoDoStoryDeps.ts
// Dependências de verdade do aviso de pronta pelo story (avisoDoStory.ts): Supabase e o envio de avisos de OS.
// O cliente do Supabase aqui é o de serviço: quem chama é o relógio da fila, sem sessão de usuário.
import type { SupabaseClient } from '@supabase/supabase-js'
import { lerConfigAvisos } from './avisos'
import { notificarEventoOS } from './notify'
import type { Deps, OsDoStory } from './avisoDoStory'

const STORIES_POR_CONSULTA = 200

export function depsDoAvisoDoStory(supabase: SupabaseClient): Deps {
  const falhou = (onde: string, mensagem: string): never => { throw new Error(`${onde}: ${mensagem}`) }

  return {
    async lojas() {
      // Só lojas com a fila de aprovação ligada (linha em marketing_config) e com WhatsApp configurado
      const fila = await supabase.from('marketing_config').select('filial_id')
      if (fila.error) falhou('configuração da fila', fila.error.message)
      const ids = (fila.data ?? []).map((l) => l.filial_id as string)
      if (!ids.length) return []
      const wa = await supabase.from('wa_config').select('filial_id, avisos').in('filial_id', ids)
      if (wa.error) falhou('configuração dos avisos', wa.error.message)
      return (wa.data ?? []).map((l) => {
        const config = lerConfigAvisos(l.avisos)
        return { filialId: l.filial_id as string, ligado: config.story_pronta, desde: config.story_pronta_desde }
      })
    },
    async numerosDosStories(filialId, desde) {
      const { data, error } = await supabase.from('marketing_fila').select('dados')
        .eq('filial_id', filialId).eq('tipo', 'story').gte('criado_em', desde)
        .order('criado_em', { ascending: true }).limit(STORIES_POR_CONSULTA)
      if (error) falhou('stories da fila', error.message)
      // Story gravado sem OS não tem número: não avisa ninguém
      return (data ?? []).map((l) => (l.dados as { os?: unknown } | null)?.os).filter((n): n is number => Number.isInteger(n))
    },
    async ordens(filialId, numeros) {
      const { data, error } = await supabase.from('ordens_servico').select('id, numero, status, created_at, deleted_at, wa_avisos')
        .eq('filial_id', filialId).in('numero', numeros).order('numero', { ascending: true })
      if (error) falhou('ordens de serviço', error.message)
      return (data ?? []) as OsDoStory[]
    },
    async marcarPronta(os) {
      const { data, error } = await supabase.from('ordens_servico')
        .update({ status: 'pronta', updated_at: new Date().toISOString() })
        .eq('id', os.id).eq('status', os.status).is('deleted_at', null).select('id')
      if (error) falhou('marcar pronta', error.message)
      return (data ?? []).length > 0
    },
    // `forcar`: este aviso tem interruptor próprio (story_pronta), independente do de "Pronta" por mudança de status
    async avisar(osId) {
      return (await notificarEventoOS(osId, 'pronta', { forcar: true })).resultado
    },
  }
}
