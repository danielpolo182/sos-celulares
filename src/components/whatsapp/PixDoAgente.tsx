'use client'
// Chave Pix que o agente envia quando o cliente pede, com um teste que manda as mensagens
// para o WhatsApp do responsável.
import { useState } from 'react'
import { ConfigPix, TIPOS_DE_CHAVE, TipoDeChavePix, lerConfigPix, pixConfigurado } from '@/lib/whatsapp/pix'

type Teste = { final: string }

const campo = { width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' } as const
const rotulo = { fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 } as const
const ajuda = { fontSize: 11, color: '#94a3b8', marginTop: 4, lineHeight: 1.5 } as const
const EXEMPLO: Record<TipoDeChavePix, string> = {
  telefone: '41 99999-0000', cpf: '000.000.000-00', cnpj: '00.000.000/0001-00', email: 'loja@exemplo.com', aleatoria: '123e4567-e12b-12d1-a456-426655440000',
}

export default function PixDoAgente({ pix, onChange }: { pix: ConfigPix; onChange: (p: ConfigPix) => void }) {
  const [testando, setTestando] = useState(false)
  const [teste, setTeste] = useState<Teste | null>(null)
  const [erro, setErro] = useState('')

  // O que está digitado só vira chave limpa ao salvar; aqui a leitura serve para avisar se está válido
  const lido = lerConfigPix(pix)
  const pronto = pixConfigurado(lido)
  const chaveInvalida = pix.chave.trim() !== '' && lido.chave === ''

  async function testar() {
    setTestando(true); setErro(''); setTeste(null)
    try {
      const res = await fetch('/api/whatsapp/agente/pix-teste', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pix }) })
      // Sessão caída: a rota redireciona para o login em vez de responder
      if (res.redirected) { setErro('Sua sessão caiu. Entre de novo e repita o teste.'); setTestando(false); return }
      const json = await res.json().catch(() => null)
      if (!res.ok || !json) setErro(json?.error ?? `erro ${res.status}`)
      else setTeste(json as Teste)
    } catch (e) {
      setErro(String(e))
    }
    setTestando(false)
  }

  return (
    <div style={{ gridColumn: '1 / -1', borderTop: '1px solid #e2e8f0', paddingTop: 14, marginTop: 4 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>Pix pelo agente</div>
      <div style={ajuda}>Com a chave e o titular preenchidos, o agente envia o Pix quando o cliente pede: uma mensagem com o titular e outra só com o que copiar. Com a OS localizada vai o Pix copia e cola, que já abre com o valor; sem OS, vai a chave. Em branco, ele não fala de Pix. O agente nunca confirma pagamento: ele pede o comprovante e avisa que a loja confere.</div>
      <div style={{ display: 'grid', gridTemplateColumns: '180px 1fr', gap: 12, marginTop: 10 }}>
        <div>
          <label style={rotulo}>Tipo da chave</label>
          <select name="wa-pix-tipo" style={{ ...campo, background: '#fff' }} value={pix.tipo} onChange={e => onChange({ ...pix, tipo: e.target.value as TipoDeChavePix })}>
            {TIPOS_DE_CHAVE.map(t => <option key={t.id} value={t.id}>{t.rotulo}</option>)}
          </select>
        </div>
        <div>
          <label style={rotulo}>Chave Pix</label>
          <input name="wa-pix-chave" autoComplete="off" style={{ ...campo, borderColor: chaveInvalida ? '#fca5a5' : '#e2e8f0' }} value={pix.chave} onChange={e => onChange({ ...pix, chave: e.target.value })} placeholder={EXEMPLO[pix.tipo]} />
          {chaveInvalida && <div style={{ ...ajuda, color: '#b91c1c' }}>A chave não está no formato do tipo escolhido. Assim ela não é salva.</div>}
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={rotulo}>Nome do titular (como aparece no banco de quem paga)</label>
          <input name="wa-pix-titular" autoComplete="off" maxLength={80} style={campo} value={pix.titular} onChange={e => onChange({ ...pix, titular: e.target.value })} />
        </div>
      </div>
      <div style={{ marginTop: 12 }}>
        <button onClick={testar} disabled={testando || !pronto} style={{ padding: '7px 14px', background: '#fff', color: pronto ? '#2563eb' : '#94a3b8', border: `1px solid ${pronto ? '#bfdbfe' : '#e2e8f0'}`, borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: testando ? 'wait' : pronto ? 'pointer' : 'not-allowed' }}>
          {testando ? 'Enviando…' : 'Testar Pix'}
        </button>
        <span style={{ ...ajuda, marginLeft: 10 }}>Envia para o WhatsApp do responsável um exemplo de R$ 1,00. Não precisa salvar antes.</span>
        {erro && <div style={{ marginTop: 8, fontSize: 12, borderRadius: 8, padding: '10px 12px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b' }}>⚠ {erro}</div>}
        {teste && (
          <div style={{ marginTop: 8, fontSize: 12, lineHeight: 1.6, borderRadius: 8, padding: '10px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155' }}>
            <div style={{ color: '#166534' }}>✓ Duas mensagens enviadas para o número de final {teste.final}.</div>
            <div>Se nada chegar, mande antes um "oi" desse número para a loja e teste de novo: fora das 24 horas o WhatsApp não entrega.</div>
          </div>
        )}
      </div>
    </div>
  )
}
