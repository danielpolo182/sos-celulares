// Dependências de verdade da coleta de métricas (metricas.ts): Supabase e API da Meta.
// O cliente do Supabase aqui é o de serviço: a coleta roda no relógio, sem sessão de usuário.
// Tabelas: supabase-migration-marketing-metricas.sql. Sem a migração rodada, a coleta só registra o erro no log.
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  contaInstagram, resumoDaConta, storiesNoAr, midiasRecentes, metricasDaMidia, navegacaoDoStory, totaisDaConta, novosSeguidores,
} from './instagram'
import type { DepsMetricas } from './metricas'

export function depsDeMetricas(supabase: SupabaseClient, token: string): DepsMetricas {
  const falhou = (onde: string, mensagem: string): never => { throw new Error(`${onde}: ${mensagem}`) }

  return {
    agora: () => new Date(),
    async lojas() {
      const { data, error } = await supabase.from('marketing_config').select('filial_id, ig_user_id, metricas_em')
      if (error) falhou('configuração', error.message)
      return (data ?? []).map((l) => ({
        filialId: l.filial_id as string, igUserId: (l.ig_user_id as string | null) ?? null, metricasEm: (l.metricas_em as string | null) ?? null,
      }))
    },
    // Troca a marca só se ela ainda é a que foi lida: duas chamadas ao mesmo tempo não coletam em dobro
    async reservarColeta(filialId, anterior, agoraIso) {
      const troca = supabase.from('marketing_config').update({ metricas_em: agoraIso }).eq('filial_id', filialId)
      const { data, error } = await (anterior === null ? troca.is('metricas_em', null) : troca.eq('metricas_em', anterior)).select('filial_id')
      if (error) falhou('reservar coleta', error.message)
      return (data ?? []).length === 1
    },
    async devolverColeta(filialId, anterior) {
      const { error } = await supabase.from('marketing_config').update({ metricas_em: anterior }).eq('filial_id', filialId)
      if (error) falhou('devolver coleta', error.message)
    },
    async igUserId() {
      return (await contaInstagram(token)).id
    },
    meta: {
      conta: (igId) => resumoDaConta(igId, token),
      stories: (igId) => storiesNoAr(igId, token),
      midias: (igId, max) => midiasRecentes(igId, max, token),
      metricasDaMidia: (id, metricas) => metricasDaMidia(id, metricas, token),
      navegacaoDoStory: (id) => navegacaoDoStory(id, token),
      totaisDaConta: (igId, desde, ate, metricas) => totaisDaConta(igId, desde, ate, metricas, token),
      divisaoDaConta: (igId, desde, ate, metricas, por) => totaisDaConta(igId, desde, ate, metricas, token, por),
      novosSeguidores: (igId, desde, ate) => novosSeguidores(igId, desde, ate, token),
    },
    async itensDaFila(filialId, midiaIds) {
      const { data, error } = await supabase.from('marketing_fila').select('id, titulo, dados, ig_media_id')
        .eq('filial_id', filialId).in('ig_media_id', midiaIds)
      if (error) falhou('itens da fila', error.message)
      const porMidia: Record<string, { id: string; titulo: string; dados: unknown }> = {}
      for (const l of data ?? []) porMidia[String(l.ig_media_id)] = { id: l.id as string, titulo: l.titulo as string, dados: l.dados }
      return porMidia
    },
    async diasGravados(filialId, desde) {
      const { data, error } = await supabase.from('marketing_conta_dia').select('dia').eq('filial_id', filialId).gte('dia', desde)
      if (error) falhou('dias gravados', error.message)
      return (data ?? []).map((l) => String(l.dia))
    },
    // As duas gravações trocam só as colunas enviadas: story "com menos de 5" não apaga número já gravado,
    // e reler o dia de ontem não apaga a fotografia dos seguidores feita quando ele era "hoje".
    async gravarMidia(linha) {
      const { error } = await supabase.from('marketing_metricas').upsert(linha, { onConflict: 'filial_id,ig_media_id' })
      if (error) falhou('gravar mídia', error.message)
    },
    async gravarDia(linha) {
      const { error } = await supabase.from('marketing_conta_dia').upsert(linha, { onConflict: 'filial_id,dia' })
      if (error) falhou('gravar dia', error.message)
    },
  }
}
