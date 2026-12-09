// Teclado numérico desenhado na tela da bancada, para o número da OS: com ele o teclado
// do Android não precisa abrir. Conferência: node --no-warnings src/lib/bancada/conferir-teclado.mjs

export const MAX_DIGITOS = 7

// Na ordem de um telefone, em três colunas
export const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'limpar', '0', 'apagar'] as const
export type Tecla = typeof TECLAS[number]

// O que a tecla faz com o número já digitado
export function teclar(atual: string, tecla: string): string {
  if (tecla === 'limpar') return ''
  if (tecla === 'apagar') return atual.slice(0, -1)
  if (!/^\d$/.test(tecla)) return atual
  // Número de OS não começa com zero
  if (atual === '' && tecla === '0') return ''
  return atual.length >= MAX_DIGITOS ? atual : atual + tecla
}
