// Conferência da grade de horários da fila de aprovação.
// Rodar: node --no-warnings src/lib/marketing/conferir-grade.mjs   (o Node 24 carrega o TypeScript direto)
// Instantes em UTC; Brasília = UTC-3. Calendário: 27/11/2026 é sexta, 28 sábado, 29 domingo, 30 segunda.
import assert from 'node:assert/strict'
import { HORARIOS_PADRAO, DIAS_PADRAO, proximoHorario, distribuir } from './grade.ts'

const d = (iso) => new Date(iso)
const iso = (x) => x.toISOString().replace('.000Z', 'Z')
let casos = 0
const confere = (nome, obtido, esperado) => { assert.equal(iso(obtido), esperado, nome); casos++ }

assert.deepEqual(HORARIOS_PADRAO, ['07:30', '12:00', '18:00', '20:30'])
assert.deepEqual(DIAS_PADRAO, [1, 2, 3, 4, 5], 'de segunda a sexta')

confere('antes do primeiro horário', proximoHorario(d('2026-11-27T09:00:00Z'), HORARIOS_PADRAO, []), '2026-11-27T10:30:00Z')
confere('faltam 10 minutos exatos: ainda vale', proximoHorario(d('2026-11-27T10:20:00Z'), HORARIOS_PADRAO, []), '2026-11-27T10:30:00Z')
confere('faltam 5 minutos: pula para o seguinte', proximoHorario(d('2026-11-27T10:25:00Z'), HORARIOS_PADRAO, []), '2026-11-27T15:00:00Z')
confere('dois horários ocupados', proximoHorario(d('2026-11-27T09:00:00Z'), HORARIOS_PADRAO,
  [d('2026-11-27T10:30:00Z'), d('2026-11-27T15:00:00Z')]), '2026-11-27T21:00:00Z')
confere('sexta cheia vai para segunda', proximoHorario(d('2026-11-27T09:00:00Z'), HORARIOS_PADRAO,
  [d('2026-11-27T10:30:00Z'), d('2026-11-27T15:00:00Z'), d('2026-11-27T21:00:00Z'), d('2026-11-27T23:30:00Z')]), '2026-11-30T10:30:00Z')
confere('sexta 20h25 em Brasília: segunda 7h30', proximoHorario(d('2026-11-27T23:25:00Z'), HORARIOS_PADRAO, []), '2026-11-30T10:30:00Z')
confere('sexta 22h em Brasília (já é sábado em UTC): segunda 7h30', proximoHorario(d('2026-11-28T01:00:00Z'), HORARIOS_PADRAO, []), '2026-11-30T10:30:00Z')
confere('sábado de manhã: segunda', proximoHorario(d('2026-11-28T12:00:00Z'), HORARIOS_PADRAO, []), '2026-11-30T10:30:00Z')
confere('domingo 22h em Brasília (já é segunda em UTC): segunda 7h30', proximoHorario(d('2026-11-30T01:00:00Z'), HORARIOS_PADRAO, []), '2026-11-30T10:30:00Z')
confere('virada de mês', proximoHorario(d('2026-11-30T23:40:00Z'), HORARIOS_PADRAO, []), '2026-12-01T10:30:00Z')
confere('quinta à noite: sexta', proximoHorario(d('2026-11-27T00:00:00Z'), HORARIOS_PADRAO, []), '2026-11-27T10:30:00Z')
confere('todos os dias, quando a loja pede', proximoHorario(d('2026-11-27T23:25:00Z'), HORARIOS_PADRAO, [], [0, 1, 2, 3, 4, 5, 6]), '2026-11-28T10:30:00Z')

const seis = distribuir(d('2026-11-27T09:00:00Z'), HORARIOS_PADRAO, [], 6).map(iso)
assert.deepEqual(seis, ['2026-11-27T10:30:00Z', '2026-11-27T15:00:00Z', '2026-11-27T21:00:00Z', '2026-11-27T23:30:00Z',
  '2026-11-30T10:30:00Z', '2026-11-30T15:00:00Z'], 'seis itens: quatro na sexta, dois na segunda, sem repetir')
casos++

assert.throws(() => proximoHorario(d('2026-11-27T09:00:00Z'), [], []), /grade sem horários/)
assert.throws(() => distribuir(d('2026-11-27T09:00:00Z'), [], [], 2), /grade sem horários/)
assert.throws(() => proximoHorario(d('2026-11-27T09:00:00Z'), HORARIOS_PADRAO, [], []), /grade sem dias/)
casos++

console.log(`grade: ${casos} casos ok`)
