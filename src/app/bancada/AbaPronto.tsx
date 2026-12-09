'use client'
// Aba "Pronto" da bancada: digita o número da OS do aparelho que ficou pronto e
// aperta Enter. O sistema muda a OS para "Pronta" e avisa o cliente pelo WhatsApp.
import { useEffect, useRef, useState } from 'react'
import { pediuLogin } from '@/lib/bancada/entregaRapida'
import { teclar } from '@/lib/bancada/teclado'
import Teclado from './Teclado'

type ResumoOS = { numero: number; cliente: string; telefone: string; aparelho: string; statusAtual: string }
type Aviso = { resultado: string; erro?: string }
type Registro = { hora: string; numero: number; cliente: string; aparelho: string; aviso: string; ok: boolean }
type Mensagem = { texto: string; ok: boolean; entrar?: boolean }

const VERDE = '#22c55e'
const CHAVE_DE_CONFIRMACAO = 'bancada-confirmar'

function textoDoAviso(a: Aviso): { texto: string; ok: boolean } {
  switch (a.resultado) {
    case 'enviado': return { texto: 'WhatsApp enviado ao cliente', ok: true }
    case 'ja_avisado': return { texto: 'Cliente já tinha sido avisado; não enviei de novo', ok: true }
    case 'sem_telefone': return { texto: 'OS marcada como pronta, mas ela não tem telefone: cliente NÃO avisado', ok: false }
    case 'sem_whatsapp': return { texto: 'OS marcada como pronta, mas o WhatsApp da loja não está configurado: cliente NÃO avisado', ok: false }
    case 'falhou': return { texto: `OS marcada como pronta, mas o WhatsApp recusou o envio: ${a.erro ?? 'motivo não informado'}`, ok: false }
    default: return { texto: 'OS marcada como pronta; aviso não enviado', ok: false }
  }
}

export default function AbaPronto({ ativa }: { ativa: boolean }) {
  const [numero, setNumero] = useState('')
  const [pendente, setPendente] = useState<ResumoOS | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [mensagem, setMensagem] = useState<Mensagem | null>(null)
  const [historico, setHistorico] = useState<Registro[]>([])
  const [confirmar, setConfirmar] = useState(true)
  const campo = useRef<HTMLInputElement>(null)

  useEffect(() => {
    try { if (localStorage.getItem(CHAVE_DE_CONFIRMACAO) === 'nao') setConfirmar(false) } catch { /* sem armazenamento local */ }
  }, [])

  // Ao abrir a aba, o campo já fica pronto para digitar
  useEffect(() => { if (ativa) campo.current?.focus() }, [ativa])

  const focar = () => setTimeout(() => campo.current?.focus(), 50)

  function trocarConfirmacao(valor: boolean) {
    setConfirmar(valor)
    try { localStorage.setItem(CHAVE_DE_CONFIRMACAO, valor ? 'sim' : 'nao') } catch { /* sem armazenamento local */ }
    focar()
  }

  function limpar() { setNumero(''); setPendente(null); focar() }

  async function enviar() {
    if (ocupado || !numero.trim()) return
    setOcupado(true); setMensagem(null)
    try {
      // Sem conferência, o primeiro Enter já confirma
      const res = await fetch('/api/bancada', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ numero, confirmar: !confirmar || !!pendente }),
      })
      const json = await res.json().catch(() => ({ error: 'Resposta inesperada do servidor.' })) as { error?: string; os?: ResumoOS; feito?: boolean; aviso?: Aviso }
      if (pediuLogin({ status: res.status, redirected: res.redirected, url: res.url })) {
        // Sessão caída: o sistema manda a chamada para a tela de login em vez de responder
        setMensagem({ texto: 'Faça login no OctaOS neste aparelho.', ok: false, entrar: true })
        setPendente(null)
      } else if (!res.ok) {
        setMensagem({ texto: json.error ?? 'Não deu certo. Tente de novo.', ok: false })
        setPendente(null); setNumero('')
      } else if (json.feito && json.os && json.aviso) {
        const aviso = textoDoAviso(json.aviso)
        setMensagem({ texto: `OS ${json.os.numero} pronta. ${aviso.texto}.`, ok: aviso.ok })
        setHistorico(h => [{
          hora: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
          numero: json.os!.numero, cliente: json.os!.cliente, aparelho: json.os!.aparelho, aviso: aviso.texto, ok: aviso.ok,
        }, ...h].slice(0, 12))
        setPendente(null); setNumero('')
      } else if (json.os) {
        setPendente(json.os)
      }
    } catch {
      setMensagem({ texto: 'Sem conexão com o sistema. Confira a internet e tente de novo.', ok: false })
    }
    setOcupado(false)
    focar()
  }

  return (
    <>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 13, color: '#94a3b8' }}>Digite o número da OS. O cliente é avisado pelo WhatsApp que pode retirar.</div>
      </div>

      <form onSubmit={e => { e.preventDefault(); enviar() }}>
        <input ref={campo} name="numero-os" inputMode="none" pattern="[0-9]*" autoComplete="off" enterKeyHint="go" placeholder="Nº da OS"
          value={numero} disabled={ocupado}
          onChange={e => { setNumero(e.target.value.replace(/\D/g, '').slice(0, 7)); setPendente(null) }}
          style={{ width: '100%', boxSizing: 'border-box', padding: '18px 12px', borderRadius: 14, border: `2px solid ${VERDE}`, background: '#1e293b', color: '#f8fafc', fontSize: 44, fontWeight: 800, textAlign: 'center', fontFamily: 'inherit', outline: 'none', letterSpacing: 2 }} />

        {!pendente && (
          <div style={{ marginTop: 12 }}>
            <Teclado cor={VERDE} desabilitado={ocupado} onTecla={t => setNumero(n => teclar(n, t))} />
          </div>
        )}

        {pendente && (
          <div style={{ marginTop: 12, background: '#1e293b', border: `2px solid ${VERDE}`, borderRadius: 14, padding: 14 }}>
            <div style={{ fontSize: 13, color: '#94a3b8' }}>OS nº {pendente.numero} · hoje está como &quot;{pendente.statusAtual}&quot;</div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{pendente.cliente}</div>
            <div style={{ fontSize: 16, color: '#cbd5e1', marginTop: 2 }}>{pendente.aparelho}{pendente.telefone ? ` · telefone ${pendente.telefone}` : ' · SEM TELEFONE'}</div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: pendente ? '1fr 2fr' : '1fr', gap: 10, marginTop: 12 }}>
          {pendente && (
            <button type="button" onClick={limpar} disabled={ocupado}
              style={{ padding: 16, borderRadius: 14, border: '2px solid #334155', background: 'transparent', color: '#cbd5e1', fontSize: 17, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer' }}>
              Cancelar
            </button>
          )}
          <button type="submit" disabled={ocupado || !numero}
            style={{ padding: 16, borderRadius: 14, border: 'none', background: VERDE, color: '#0f172a', fontSize: 19, fontWeight: 800, fontFamily: 'inherit', cursor: 'pointer', opacity: ocupado || !numero ? 0.5 : 1 }}>
            {ocupado ? 'Aguarde…' : pendente ? 'Confirmar: está pronta' : confirmar ? 'Buscar OS' : 'Marcar como pronta'}
          </button>
        </div>
      </form>

      {mensagem && (
        <div role="status" style={{ background: mensagem.ok ? '#14532d' : '#7f1d1d', border: `1px solid ${mensagem.ok ? VERDE : '#f87171'}`, borderRadius: 12, padding: '12px 14px', fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>
          {mensagem.ok ? '✓ ' : '⚠ '}{mensagem.texto}
          {mensagem.entrar && (
            <a href="/login" style={{ display: 'block', marginTop: 10, padding: 12, borderRadius: 10, background: '#f8fafc', color: '#0f172a', textAlign: 'center', fontWeight: 800, textDecoration: 'none' }}>Entrar</a>
          )}
        </div>
      )}

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#94a3b8' }}>
        <input type="checkbox" checked={confirmar} onChange={e => trocarConfirmacao(e.target.checked)} style={{ width: 18, height: 18 }} />
        Mostrar o nome do cliente antes de enviar (dois Enter)
      </label>

      {historico.length > 0 && (
        <div style={{ marginTop: 4 }}>
          <div style={{ fontSize: 12, color: '#64748b', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>Feito agora</div>
          {historico.map((h, i) => (
            <div key={i} style={{ display: 'flex', gap: 10, padding: '8px 0', borderTop: '1px solid #1e293b', fontSize: 14, alignItems: 'baseline' }}>
              <span style={{ color: '#64748b', width: 44, flexShrink: 0 }}>{h.hora}</span>
              <span style={{ fontWeight: 800, width: 54, flexShrink: 0 }}>{h.numero}</span>
              <span style={{ color: h.ok ? '#cbd5e1' : '#fca5a5', minWidth: 0 }}>{h.cliente} · {h.aparelho}{h.ok ? '' : ` · ${h.aviso}`}</span>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
