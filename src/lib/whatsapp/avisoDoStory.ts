// src/lib/whatsapp/avisoDoStory.ts
// Aviso de "pronto para retirada" disparado pelo story da bancada: quando o programa da loja põe o story de uma
// OS na fila de aprovação, o aparelho está pronto. A OS passa para "pronta" e o cliente recebe o aviso.
// Quem chama é o relógio da fila (a cada 5 minutos), porque o programa grava direto no banco.
//
// A regra que manda aqui: nunca avisar o mesmo cliente duas vezes pela mesma OS. Story refeito ou republicado
// não gera aviso novo. O registro de quem já foi avisado é ordens_servico.wa_avisos.pronta (mais a linha em wa_logs).
//
// Módulo puro, sem dependências do projeto: banco e WhatsApp entram por `Deps` (as de verdade ficam em
// avisoDoStoryDeps.ts) e conferir-aviso-do-story.mjs o carrega direto.

export const HORA_INICIO = 8             // hora de Brasília a partir da qual o aviso pode sair
export const HORA_FIM = 20               // e a partir da qual espera a manhã seguinte
export const DIAS_MAX_DA_OS = 60         // OS mais velha que isto não é avisada: número digitado errado costuma cair numa OS antiga
export const JANELA_DE_STORIES_H = 72    // o relógio olha os stories criados neste intervalo
export const AVISOS_POR_TOQUE = 5        // o que passar disso sai no toque seguinte

const EM_ANDAMENTO = ['aberta', 'aguardando_diagnostico', 'em_orcamento', 'aguardando_peca', 'em_reparo', 'em_andamento']
const HORA_MS = 3_600_000
const DIA_MS = 24 * HORA_MS

export type OsDoStory = {
  id: string; numero: number; status: string; created_at: string
  deleted_at: string | null; wa_avisos: Record<string, string> | null
}
export type Decisao = 'avisar' | 'ja_avisado' | 'fora_de_andamento' | 'os_antiga' | 'os_apagada'

/** Das 8h às 20h de Brasília (que não tem horário de verão). */
export function horaDeAvisar(agora: Date): boolean {
  const hora = new Date(agora.getTime() - 3 * HORA_MS).getUTCHours()
  return hora >= HORA_INICIO && hora < HORA_FIM
}

export function decidirAvisoDoStory(os: OsDoStory, agora: Date): Decisao {
  if (os.deleted_at) return 'os_apagada'
  const anterior = os.wa_avisos?.pronta
  if (anterior && !anterior.startsWith('erro:')) return 'ja_avisado'
  if (!EM_ANDAMENTO.includes(os.status)) return 'fora_de_andamento'
  const aberta = Date.parse(os.created_at)
  if (Number.isNaN(aberta) || agora.getTime() - aberta > DIAS_MAX_DA_OS * DIA_MS) return 'os_antiga'
  return 'avisar'
}

/**
 * A partir de que momento os stories contam: nunca antes de o aviso ser ligado (para não avisar os clientes
 * dos stories que já estavam na fila) e nunca mais que a janela para trás. null = não há o que olhar.
 */
export function desdeQuando(ligadoDesde: string | null, agora: Date): string | null {
  const ligado = ligadoDesde ? Date.parse(ligadoDesde) : NaN
  if (Number.isNaN(ligado)) return null
  return new Date(Math.max(ligado, agora.getTime() - JANELA_DE_STORIES_H * HORA_MS)).toISOString()
}

export type Deps = {
  /** Lojas com a fila de aprovação ligada, com o interruptor do aviso e desde quando ele está ligado. */
  lojas(): Promise<{ filialId: string; ligado: boolean; desde: string | null }[]>
  /** Números de OS dos stories que entraram na fila da loja a partir de `desde`. */
  numerosDosStories(filialId: string, desde: string): Promise<number[]>
  ordens(filialId: string, numeros: number[]): Promise<OsDoStory[]>
  /** Status lido -> "pronta", atômico. false quando a OS já não está como foi lida (outro toque levou). */
  marcarPronta(os: OsDoStory): Promise<boolean>
  /** Envia o aviso de pronta e registra. Devolve o resultado do envio ('enviado', 'sem_telefone', 'falhou'…). */
  avisar(osId: string): Promise<string>
}

export type Resumo = { avisados: number; semEnvio: number; foraDeHora?: true }

export async function avisarStoriesProntos(deps: Deps, agora: Date, max = AVISOS_POR_TOQUE): Promise<Resumo> {
  const resumo: Resumo = { avisados: 0, semEnvio: 0 }
  if (!horaDeAvisar(agora)) return { ...resumo, foraDeHora: true }

  let tocadas = 0
  for (const loja of await deps.lojas()) {
    const desde = loja.ligado ? desdeQuando(loja.desde, agora) : null
    if (!desde) continue
    const numeros = [...new Set(await deps.numerosDosStories(loja.filialId, desde))]
    if (!numeros.length) continue

    for (const os of await deps.ordens(loja.filialId, numeros)) {
      if (tocadas >= max) return resumo
      if (decidirAvisoDoStory(os, agora) !== 'avisar') continue
      // Só quem conseguiu mudar o status envia: dois toques ao mesmo tempo não avisam em dobro
      if (!(await deps.marcarPronta(os))) continue
      tocadas++
      try {
        if ((await deps.avisar(os.id)) === 'enviado') resumo.avisados++
        else resumo.semEnvio++
      } catch {
        // A OS já está "pronta" e não volta a ser tentada: o aviso que faltou sai pelo botão de WhatsApp da OS
        resumo.semEnvio++
      }
    }
  }
  return resumo
}
