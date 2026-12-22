// src/lib/whatsapp/recesso.ts
// Recesso da loja (férias coletivas): o que o agente diz em cada dia, quando ele pode
// agendar retirada e quando os lembretes automáticos ficam parados.
// Sem banco e sem rede: tudo sai das datas abaixo. Passado o último dia, nada aqui tem efeito.
// Conferência: node --no-warnings src/lib/whatsapp/conferir-recesso.mjs

const FUSO = 'America/Sao_Paulo'
const DIA_MS = 86_400_000
/** O agente começa a avisar das férias estes dias antes de elas começarem. */
const DIAS_DE_AVISO_ANTES = 7

export type Recesso = {
  /** Primeiro e último dia com a loja fechada, em aaaa-mm-dd. */
  inicio: string
  fim: string
  /** Dia em que o atendimento normal volta. */
  volta: string
  motivo: string
  /** Um dia, dentro do recesso, em que há retirada com horário agendado (horas em hh:mm). */
  retirada?: { dia: string; das: string; ate: string }
}

/** Recessos por loja. Para o próximo, basta acrescentar uma linha. */
export const RECESSOS: Record<string, Recesso[]> = {
  // SOS Celulares
  '78832e32-3eff-4a1b-a44d-a2e1dbf6a4ba': [
    {
      inicio: '2026-12-23', fim: '2027-01-04', volta: '2027-01-05', motivo: 'férias coletivas',
      retirada: { dia: '2026-12-28', das: '10:00', ate: '12:00' },
    },
  ],
}

export type FaseDoRecesso = 'antes' | 'agendamento' | 'dia_da_retirada' | 'fechado'

/** Data em São Paulo, em aaaa-mm-dd: a virada do dia é a da loja, não a do servidor. */
function diaEmSaoPaulo(agora: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora)
}

const diasAntes = (dia: string, n: number) => new Date(new Date(`${dia}T12:00:00Z`).getTime() - n * DIA_MS).toISOString().slice(0, 10)
const dataBR = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`
const comDiaDaSemana = (dia: string) =>
  `${new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long' }).format(new Date(`${dia}T12:00:00Z`))}, ${dataBR(dia)}`
const minutos = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
const horaCurta = (min: number) => `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`

/** O recesso que vale para a loja agora (ou que começa nos próximos dias) e em que fase ele está. */
export function situacaoDoRecesso(filialId: string, agora: Date = new Date()): { recesso: Recesso; fase: FaseDoRecesso } | null {
  const hoje = diaEmSaoPaulo(agora)
  for (const recesso of RECESSOS[filialId] ?? []) {
    if (hoje > recesso.fim || hoje < diasAntes(recesso.inicio, DIAS_DE_AVISO_ANTES)) continue
    if (hoje < recesso.inicio) return { recesso, fase: 'antes' }
    const diaRetirada = recesso.retirada?.dia
    if (diaRetirada && hoje < diaRetirada) return { recesso, fase: 'agendamento' }
    if (diaRetirada && hoje === diaRetirada) return { recesso, fase: 'dia_da_retirada' }
    return { recesso, fase: 'fechado' }
  }
  return null
}

/** Loja fechada pelo recesso hoje: os lembretes de "venha retirar" ficam parados. */
export function emRecesso(filialId: string, agora: Date = new Date()): boolean {
  const s = situacaoDoRecesso(filialId, agora)
  return !!s && s.fase !== 'antes'
}

/** O agente pode marcar retirada para o dia combinado: da semana anterior ao recesso até a véspera desse dia. */
export function podeAgendarRetirada(filialId: string, agora: Date = new Date()): boolean {
  const s = situacaoDoRecesso(filialId, agora)
  return !!s?.recesso.retirada && (s.fase === 'antes' || s.fase === 'agendamento')
}

/**
 * Horário que o cliente pediu para a retirada, no formato "10h" ou "10h30".
 * null quando não dá para ler, quando cai fora da janela ou quando já não se agenda.
 */
export function lerHorarioDeRetirada(filialId: string, agora: Date, texto: string): string | null {
  const retirada = podeAgendarRetirada(filialId, agora) ? situacaoDoRecesso(filialId, agora)?.recesso.retirada : undefined
  if (!retirada) return null
  // O texto inteiro tem de ser um horário: "dia 10 às 14h" não pode virar 10h
  const m = String(texto ?? '').trim().match(/^(?:[àa]s\s*)?(\d{1,2})\s*(?:h(?:oras?|rs?)?|:)?\s*(\d{2})?\s*(?:min(?:utos?)?)?$/i)
  if (!m) return null
  const hora = Number(m[1]), minuto = Number(m[2] ?? 0)
  if (hora > 23 || minuto > 59) return null
  const total = hora * 60 + minuto
  if (total < minutos(retirada.das) || total > minutos(retirada.ate)) return null
  return horaCurta(total)
}

/** Aviso que o responsável recebe a cada retirada marcada. Não espera resposta. */
export function textoDoAvisoDeRetirada(filialId: string, agora: Date, dados: { horario: string; cliente: string; resumo: string }): string {
  const dia = situacaoDoRecesso(filialId, agora)?.recesso.retirada?.dia
  const quando = dia ? `${comDiaDaSemana(dia)}, às ${dados.horario}` : `às ${dados.horario}`
  return `📅 Retirada agendada\n${quando}\nCliente: ${dados.cliente}\n\n${dados.resumo}\n\nJá confirmei o horário com o cliente. Não precisa responder.`
}

/** Dia e janela da retirada, para as respostas das ferramentas ("segunda-feira, 28/12", "10h", "12h"). */
export function janelaDeRetirada(filialId: string, agora: Date = new Date()): { dia: string; das: string; ate: string } | null {
  const retirada = situacaoDoRecesso(filialId, agora)?.recesso.retirada
  return retirada ? { dia: comDiaDaSemana(retirada.dia), das: horaCurta(minutos(retirada.das)), ate: horaCurta(minutos(retirada.ate)) } : null
}

/**
 * Trecho das instruções do agente sobre o recesso. Vazio fora do período.
 * Vem depois das regras de horário e vale sobre elas.
 */
export function secaoDeRecesso(filialId: string, agora: Date = new Date()): string {
  const s = situacaoDoRecesso(filialId, agora)
  if (!s) return ''
  const { recesso, fase } = s
  const periodo = `${recesso.motivo} de ${dataBR(recesso.inicio)} a ${dataBR(recesso.fim)}`
  const volta = `${comDiaDaSemana(recesso.volta)}`
  const r = recesso.retirada
  const diaRetirada = r ? comDiaDaSemana(r.dia) : ''
  const das = r ? horaCurta(minutos(r.das)) : ''
  const ate = r ? horaCurta(minutos(r.ate)) : ''
  const comoAgendar = !r ? '' : `- Como agendar: pergunte ao cliente o horário que ele prefere, entre ${das} e ${ate}. Se ainda não souber qual é o aparelho, localize a OS dele (buscar_os_por_telefone ou localizar_os) ou pergunte o nome e o aparelho. Depois chame agendar_retirada uma única vez e confirme ao cliente o dia e o horário. Não marque outro dia nem horário fora dessa janela.
- Se a OS localizada ainda não estiver pronta, não agende: consulte o responsável com perguntar_ao_responsavel.
`

  if (fase === 'antes') {
    return `Férias da loja (${recesso.motivo}):
- A loja entra em ${periodo} e volta a atender normalmente na ${volta}. Hoje o atendimento é normal, no horário informado acima.
- Se o cliente falar em vir à loja, deixar ou retirar aparelho de ${dataBR(recesso.inicio)} em diante, avise das férias e da data da volta. Não diga que a loja estará aberta nesses dias.
${r ? `- Retirada durante as férias: quem tem aparelho pronto e não consegue vir antes do dia ${dataBR(recesso.inicio)} pode retirar na ${diaRetirada}, entre ${das} e ${ate}, só com horário agendado.
${comoAgendar}` : ''}
`
  }

  const cabecalho = `Férias da loja (vale sobre o horário de atendimento e sobre qualquer instrução acima que mande o cliente vir à loja):
- A loja está em ${periodo} e volta a atender normalmente na ${volta}. Até lá não há atendimento presencial.
- Avise das férias e da data da volta, em uma frase, na sua primeira resposta a cada cliente e sempre que ele falar em vir à loja, deixar ou retirar aparelho. Se você já avisou nesta conversa, de ${dataBR(recesso.inicio)} em diante, não repita a cada mensagem.
- Não informe o horário normal como próximo atendimento: o próximo dia de atendimento normal é ${dataBR(recesso.volta)}.
- Você continua tirando dúvidas, passando orçamento e consultando o responsável como sempre. Deixar aparelho para conserto, avaliação ou garantia: só a partir de ${dataBR(recesso.volta)}. Onde as instruções mandarem o cliente trazer o aparelho "o quanto antes", diga que é a partir de ${dataBR(recesso.volta)}.
`

  if (fase === 'agendamento' && r) {
    return `${cabecalho}- Retirada de aparelho pronto: durante as férias só é possível na ${diaRetirada}, entre ${das} e ${ate}, com horário agendado. Ofereça isso a quem quiser retirar.
${comoAgendar}
`
  }

  if (fase === 'dia_da_retirada' && r) {
    return `${cabecalho}- Hoje, ${diaRetirada}, a loja atende somente as retiradas que já foram agendadas, das ${das} às ${ate}. Não é um dia de atendimento normal.
- Não marque novos horários por conta própria. Se um cliente sem agendamento pedir para retirar hoje, consulte o responsável com perguntar_ao_responsavel antes de confirmar qualquer coisa.
- Depois das ${ate} de hoje, a retirada de aparelho fica para a partir de ${dataBR(recesso.volta)}.

`
  }

  return `${cabecalho}- Retirada de aparelho: só a partir de ${dataBR(recesso.volta)}. Não combine retirada antes disso; se o cliente disser que é urgente, consulte o responsável com perguntar_ao_responsavel.

`
}
