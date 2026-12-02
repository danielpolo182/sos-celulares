// Faixa de aviso da janela Aprovações: deu certo, em andamento, erro ou atenção (especificação, seção 4.5).
import type { Tom } from '@/lib/marketing/janelaAprovacoes'

const CORES: Record<Tom, { cor: string; fundo: string; borda: string; icone: string }> = {
  certo: { cor: '#166534', fundo: '#f0fdf4', borda: '#bbf7d0', icone: 'ti-check' },
  andamento: { cor: '#1e40af', fundo: '#eff6ff', borda: '#bfdbfe', icone: 'ti-loader-2' },
  erro: { cor: '#991b1b', fundo: '#fef2f2', borda: '#fecaca', icone: 'ti-alert-triangle' },
  atencao: { cor: '#92400e', fundo: '#fffbeb', borda: '#fde68a', icone: 'ti-info-circle' },
}

export default function Aviso({ tom, children }: { tom: Tom; children: React.ReactNode }) {
  const c = CORES[tom]
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '10px 12px', borderRadius: 10, marginBottom: 14, fontSize: 13.5, lineHeight: 1.4,
      background: c.fundo, color: c.cor, border: `1px solid ${c.borda}` }}>
      <i className={`ti ${c.icone}${tom === 'andamento' ? ' octa-aprov-gira' : ''}`} style={{ fontSize: 16, marginTop: 1, flexShrink: 0 }} aria-hidden="true" />
      <span>{children}</span>
    </div>
  )
}
