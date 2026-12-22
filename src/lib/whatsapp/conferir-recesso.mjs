// Conferência do recesso da loja (férias coletivas): em que fase cada dia cai, o que o agente
// recebe nas instruções, quando pode agendar retirada e quando os lembretes ficam parados.
// Rodar: node --no-warnings src/lib/whatsapp/conferir-recesso.mjs   (o Node 24 carrega o TypeScript direto)
import assert from 'node:assert/strict'
import {
  situacaoDoRecesso, emRecesso, podeAgendarRetirada, secaoDeRecesso, lerHorarioDeRetirada, textoDoAvisoDeRetirada,
} from './recesso.ts'

let casos = 0
const igual = (a, b, nota) => { assert.deepEqual(a, b, nota); casos++ }
const casa = (texto, padrao, nota) => { assert.match(texto, padrao, nota); casos++ }
const naoCasa = (texto, padrao, nota) => { assert.doesNotMatch(texto, padrao, nota); casos++ }

const SOS = '78832e32-3eff-4a1b-a44d-a2e1dbf6a4ba'
const OUTRA = '00000000-0000-0000-0000-000000000001'
// Horário de Brasília (UTC-3)
const em = (dia, hora = '10:00') => new Date(`${dia}T${hora}:00-03:00`)
const fase = (dia, hora) => situacaoDoRecesso(SOS, em(dia, hora))?.fase ?? null

// ── Fase de cada dia ─────────────────────────────────────────
igual(fase('2026-12-10'), null, 'muito antes: nada muda')
igual(fase('2026-12-15'), null, 'oito dias antes ainda não avisa')
igual(fase('2026-12-16'), 'antes', 'a uma semana do início já avisa quem fala em vir')
igual(fase('2026-12-22'), 'antes', 'véspera: loja aberta, férias a caminho')
igual(fase('2026-12-22', '23:59'), 'antes', 'véspera até o último minuto')
igual(fase('2026-12-23', '00:01'), 'agendamento', 'primeiro dia das férias')
igual(fase('2026-12-25'), 'agendamento', 'Natal: ainda dá para agendar o dia 28')
igual(fase('2026-12-27', '23:30'), 'agendamento', 'último dia para agendar')
igual(fase('2026-12-28', '08:00'), 'dia_da_retirada', 'dia das retiradas')
igual(fase('2026-12-28', '15:00'), 'dia_da_retirada', 'dia 28 à tarde ainda é o dia das retiradas')
igual(fase('2026-12-29'), 'fechado', 'depois do dia 28 não há mais retirada')
igual(fase('2027-01-04', '23:00'), 'fechado', 'último dia das férias')
igual(fase('2027-01-05', '00:30'), null, 'dia da volta: tudo some sozinho')
igual(fase('2027-01-20'), null, 'depois da volta')
igual(situacaoDoRecesso(OUTRA, em('2026-12-25')), null, 'as férias são só da SOS; outra loja não é afetada')
// A virada do dia é pelo horário de Brasília, não pelo do servidor (UTC)
igual(situacaoDoRecesso(SOS, new Date('2026-12-23T02:00:00Z'))?.fase, 'antes', '23h de 22/12 em Brasília ainda é véspera')
igual(situacaoDoRecesso(SOS, new Date('2027-01-05T02:00:00Z'))?.fase, 'fechado', '23h de 04/01 em Brasília ainda é férias')

// ── Lembretes de retirada parados ────────────────────────────
igual(emRecesso(SOS, em('2026-12-22')), false, 'véspera: lembretes saem')
igual(emRecesso(SOS, em('2026-12-23')), true, 'férias: lembretes parados')
igual(emRecesso(SOS, em('2026-12-28')), true, 'dia 28: lembretes parados (só agendados)')
igual(emRecesso(SOS, em('2027-01-04')), true, 'último dia: parados')
igual(emRecesso(SOS, em('2027-01-05')), false, 'volta: lembretes voltam')
igual(emRecesso(OUTRA, em('2026-12-25')), false, 'outra loja: lembretes normais')

// ── Quando o agente pode agendar retirada ────────────────────
igual(podeAgendarRetirada(SOS, em('2026-12-15')), false, 'fora do período não há ferramenta')
igual(podeAgendarRetirada(SOS, em('2026-12-22')), true, 'véspera: quem não consegue vir já pode marcar o dia 28')
igual(podeAgendarRetirada(SOS, em('2026-12-23')), true, 'de 23 a 27 agenda')
igual(podeAgendarRetirada(SOS, em('2026-12-27')), true, 'dia 27 ainda agenda')
igual(podeAgendarRetirada(SOS, em('2026-12-28')), false, 'no próprio dia 28 o agente não marca sozinho')
igual(podeAgendarRetirada(SOS, em('2026-12-30')), false, 'depois do dia 28 não agenda')
igual(podeAgendarRetirada(OUTRA, em('2026-12-24')), false, 'outra loja não agenda')

// ── Instruções que o agente recebe ───────────────────────────
igual(secaoDeRecesso(SOS, em('2026-12-10')), '', 'fora do período as instruções não mudam')
igual(secaoDeRecesso(OUTRA, em('2026-12-24')), '', 'outra loja não recebe nada')
igual(secaoDeRecesso(SOS, em('2027-01-05')), '', 'na volta não sobra nada')

const antes = secaoDeRecesso(SOS, em('2026-12-22'))
casa(antes, /férias coletivas de 23\/12 a 04\/01/, 'véspera: diz o período')
casa(antes, /terça-feira, 05\/01/, 'véspera: diz o dia da volta com o dia da semana')
casa(antes, /Hoje o atendimento é normal/, 'véspera: a loja ainda está aberta')
casa(antes, /segunda-feira, 28\/12/, 'véspera: cita o dia das retiradas')
casa(antes, /entre 10h e 12h/, 'véspera: cita a janela')
casa(antes, /agendar_retirada/, 'véspera: sabe que pode agendar')
naoCasa(antes, /A loja está em férias/, 'véspera: não diz que já está fechada')

const durante = secaoDeRecesso(SOS, em('2026-12-24'))
casa(durante, /A loja está em férias coletivas de 23\/12 a 04\/01/, 'durante: está em férias')
casa(durante, /terça-feira, 05\/01/, 'durante: dia da volta')
casa(durante, /segunda-feira, 28\/12/, 'durante: dia das retiradas')
casa(durante, /entre 10h e 12h/, 'durante: janela das retiradas')
casa(durante, /agendar_retirada/, 'durante: manda usar a ferramenta')
casa(durante, /vale sobre o horário de atendimento/, 'durante: as férias valem mais que o horário normal')
casa(durante, /a partir de 05\/01/, 'durante: deixar aparelho só na volta')
casa(durante, /avise das férias/i, 'durante: avisa quem entra em contato')
naoCasa(durante, /Hoje o atendimento é normal/, 'durante: não diz que está aberta')

const dia28 = secaoDeRecesso(SOS, em('2026-12-28'))
casa(dia28, /Hoje, segunda-feira, 28\/12/, 'dia 28: é hoje')
casa(dia28, /somente.*retiradas.*agendad/i, 'dia 28: só agendados')
casa(dia28, /das 10h às 12h/, 'dia 28: janela')
casa(dia28, /perguntar_ao_responsavel/, 'dia 28: sem agendamento, consulta o responsável')
naoCasa(dia28, /agendar_retirada/, 'dia 28: não manda agendar sozinho')
casa(dia28, /terça-feira, 05\/01/, 'dia 28: dia da volta')

const fechado = secaoDeRecesso(SOS, em('2026-12-30'))
casa(fechado, /A loja está em férias coletivas de 23\/12 a 04\/01/, 'depois do dia 28: em férias')
casa(fechado, /terça-feira, 05\/01/, 'depois do dia 28: dia da volta')
naoCasa(fechado, /28\/12/, 'depois do dia 28: não oferece mais o dia 28')
naoCasa(fechado, /agendar_retirada/, 'depois do dia 28: não agenda')
casa(fechado, /retirada.*a partir de 05\/01/i, 'depois do dia 28: retirada só na volta')

// ── Horário pedido pelo cliente ──────────────────────────────
const horario = t => lerHorarioDeRetirada(SOS, em('2026-12-24'), t)
igual(horario('10h'), '10h', 'começo da janela')
igual(horario('10h30'), '10h30', 'meia hora')
igual(horario('10:30'), '10h30', 'com dois-pontos')
igual(horario('às 11h'), '11h', 'com "às"')
igual(horario('11 horas'), '11h', 'por extenso')
igual(horario('11h15min'), '11h15', 'com "min"')
igual(horario('11'), '11h', 'só o número')
igual(horario('12h'), '12h', 'fim da janela vale')
igual(horario('12:00'), '12h', 'fim da janela com dois-pontos')
igual(horario('9h30'), null, 'antes das 10h não vale')
igual(horario('12h01'), null, 'depois das 12h não vale')
igual(horario('12h30'), null, 'meio-dia e meia não vale')
igual(horario('14h'), null, 'à tarde não vale')
igual(horario('10h75'), null, 'minuto que não existe')
igual(horario(''), null, 'vazio')
igual(horario('de manhã'), null, 'sem horário')
igual(horario('dia 10 às 14h'), null, 'o dia do mês não é lido como hora')
igual(horario('28 às 11h'), null, 'texto com mais coisa além do horário não é adivinhado')
igual(horario('  11h30 '), '11h30', 'espaços em volta não atrapalham')
igual(lerHorarioDeRetirada(SOS, em('2026-12-30'), '10h'), null, 'depois do dia 28 não há horário para marcar')
igual(lerHorarioDeRetirada(OUTRA, em('2026-12-24'), '10h'), null, 'outra loja não marca')

// ── Aviso que chega ao responsável ───────────────────────────
const aviso = textoDoAvisoDeRetirada(SOS, em('2026-12-24'), { horario: '10h30', cliente: 'Fulano (41 9xxxx-0000)', resumo: 'Moto G54, OS 700, tela trocada' })
casa(aviso, /^📅 Retirada agendada/, 'aviso: título')
casa(aviso, /segunda-feira, 28\/12, às 10h30/, 'aviso: dia e hora')
casa(aviso, /Cliente: Fulano/, 'aviso: cliente')
casa(aviso, /Moto G54, OS 700/, 'aviso: resumo')
casa(aviso, /Não precisa responder/, 'aviso: não espera resposta')

console.log(`recesso: ${casos} casos conferidos, todos ok`)
