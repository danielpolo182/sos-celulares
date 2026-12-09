'use client'
// Tela da bancada, para um celular fixo ao lado do técnico, com duas abas:
// "Pronto" marca a OS como pronta e avisa o cliente; "Entregar" conclui a entrega
// de forma rápida, pelo número da OS. É a tela que o aplicativo Android abre.
import { useState } from 'react'
import AbaPronto from './AbaPronto'
import AbaEntregar from './AbaEntregar'

type Aba = 'pronto' | 'entregar'

const ABAS: { key: Aba; rotulo: string; cor: string }[] = [
  { key: 'pronto', rotulo: 'Pronto', cor: '#22c55e' },
  { key: 'entregar', rotulo: 'Entregar', cor: '#38bdf8' },
]

const coluna = { display: 'flex', flexDirection: 'column', gap: 14 } as const

export default function Bancada() {
  const [aba, setAba] = useState<Aba>('pronto')

  return (
    <div style={{ minHeight: '100dvh', background: '#0f172a', color: '#f8fafc', fontFamily: "'Segoe UI', Roboto, Arial, sans-serif", padding: 16, maxWidth: 560, margin: '0 auto', ...coluna }}>
      <div role="tablist" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {ABAS.map(a => {
          const ativa = aba === a.key
          return (
            <button key={a.key} type="button" role="tab" aria-selected={ativa} onClick={() => setAba(a.key)}
              style={{ padding: '14px 8px', borderRadius: 14, border: `2px solid ${ativa ? a.cor : '#334155'}`, background: ativa ? a.cor : 'transparent', color: ativa ? '#0f172a' : '#94a3b8', fontSize: 20, fontWeight: 800, fontFamily: 'inherit', cursor: 'pointer' }}>
              {a.rotulo}
            </button>
          )
        })}
      </div>

      {/* As duas abas ficam montadas: a lista "Feito agora" de uma não se perde ao olhar a outra */}
      <div role="tabpanel" style={{ ...coluna, display: aba === 'pronto' ? 'flex' : 'none' }}><AbaPronto ativa={aba === 'pronto'} /></div>
      <div role="tabpanel" style={{ ...coluna, display: aba === 'entregar' ? 'flex' : 'none' }}><AbaEntregar ativa={aba === 'entregar'} /></div>
    </div>
  )
}
