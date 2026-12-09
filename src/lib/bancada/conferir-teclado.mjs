// Conferência do teclado numérico da bancada (o que cada tecla faz com o número da OS).
// Rodar: node --no-warnings src/lib/bancada/conferir-teclado.mjs   (o Node 24 carrega o TypeScript direto)
import assert from 'node:assert/strict'
import { TECLAS, teclar, MAX_DIGITOS } from './teclado.ts'

let casos = 0
const igual = (a, b, nota) => { assert.deepEqual(a, b, nota); casos++ }

// Doze teclas, na ordem de um telefone: 1 a 9, limpar, 0, apagar
igual(TECLAS, ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'limpar', '0', 'apagar'])
igual(MAX_DIGITOS, 7, 'mesmo limite do campo digitado')

// Dígitos entram no fim
igual(teclar('', '7'), '7')
igual(teclar('70', '7'), '707')
igual(teclar('7', '0'), '70')

// Número de OS não começa com zero
igual(teclar('', '0'), '')

// Limite de dígitos
igual(teclar('1234567', '8'), '1234567')
igual(teclar('123456', '7'), '1234567')

// Apagar tira o último; limpar zera
igual(teclar('707', 'apagar'), '70')
igual(teclar('7', 'apagar'), '')
igual(teclar('', 'apagar'), '')
igual(teclar('707', 'limpar'), '')
igual(teclar('', 'limpar'), '')

// Tecla que não existe não muda nada
igual(teclar('70', 'x'), '70')
igual(teclar('70', '12'), '70')

console.log(`teclado: ${casos} casos ok`)
