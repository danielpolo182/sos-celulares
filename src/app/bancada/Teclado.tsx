'use client'
// Teclado numérico da bancada: teclas grandes, sempre na tela, para digitar o número da OS
// sem abrir o teclado do Android.
import { TECLAS, type Tecla } from '@/lib/bancada/teclado'

const ROTULO: Partial<Record<Tecla, string>> = { limpar: 'Limpar', apagar: '⌫' }
const NOME: Partial<Record<Tecla, string>> = { limpar: 'Limpar o número', apagar: 'Apagar o último dígito' }

export default function Teclado({ cor, desabilitado, onTecla }: { cor: string; desabilitado: boolean; onTecla: (tecla: Tecla) => void }) {
  return (
    <div role="group" aria-label="Teclado numérico" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
      {TECLAS.map(t => {
        const digito = t.length === 1
        return (
          <button key={t} type="button" disabled={desabilitado} aria-label={NOME[t] ?? t} onClick={() => onTecla(t)}
            style={{
              height: 62, borderRadius: 14, border: `2px solid ${digito ? '#334155' : cor}`, background: digito ? '#1e293b' : 'transparent',
              color: digito ? '#f8fafc' : cor, fontSize: digito ? 28 : t === 'apagar' ? 26 : 17, fontWeight: 800, fontFamily: 'inherit',
              cursor: 'pointer', opacity: desabilitado ? 0.5 : 1, touchAction: 'manipulation', userSelect: 'none',
            }}>
            {ROTULO[t] ?? t}
          </button>
        )
      })}
    </div>
  )
}
