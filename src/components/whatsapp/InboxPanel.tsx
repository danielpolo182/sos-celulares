'use client'

import { useState, useEffect, useRef, useCallback, useId } from 'react'
import { createClient } from '@/lib/supabase/client'
import { agentePausado, pausaEhManual } from '@/lib/whatsapp/botRegras'
import { caminhoDoContato, linkDoAplicativo, type ContatoDaOS, type RespostaDoContato } from '@/lib/whatsapp/contatoDaOs'
import { FILTROS_DA_CAIXA, noFiltro, rotuloDoFiltro, textoDeListaVazia, type FiltroDaCaixa } from '@/lib/whatsapp/caixa'

type Conversa = {
  id: string
  telefone: string
  nome_contato: string | null
  status: 'bot' | 'humano' | 'resolvida'
  atualizado_em: string
  ultima_mensagem: string
  ultima_direcao: 'entrada' | 'saida'
  // Ausentes enquanto o banco não tem as regras do agente (migração não rodada)
  agente_ligado?: boolean
  agente_pausado_ate?: string | null
}

type Mensagem = {
  id: string
  direcao: 'entrada' | 'saida'
  conteudo: string
  criado_em: string
  tipo: string | null
  media_path: string | null
  media_nome: string | null
  status_entrega?: string | null
  erro_entrega?: string | null
}

const CAMPOS_MENSAGEM = 'id, direcao, conteudo, criado_em, tipo, media_path, media_nome'
// Colunas de entrega vêm de uma migração posterior; a tela funciona sem elas
const CAMPOS_COM_ENTREGA = `${CAMPOS_MENSAGEM}, status_entrega, erro_entrega`

// Traduz os motivos de falha mais comuns devolvidos pela Meta
function motivoFalha(erro: string | null | undefined): string {
  if (!erro) return 'a Meta não informou o motivo'
  if (erro.includes('130497')) return 'a Meta não permite que esta conta envie para usuários deste país'
  if (erro.includes('131047')) return 'passou da janela de 24h desde a última mensagem do cliente'
  if (erro.includes('131026')) return 'o número não pode receber mensagens do WhatsApp'
  return erro
}

function StatusEntrega({ m }: { m: Mensagem }) {
  if (m.direcao !== 'saida' || !m.status_entrega) return null
  if (m.status_entrega === 'failed') {
    return <div style={{ color: '#fca5a5', marginTop: 2 }}>⚠ Não entregue: {motivoFalha(m.erro_entrega)}</div>
  }
  const lida = m.status_entrega === 'read'
  return (
    <span style={{ marginLeft: 4, color: lida ? '#60a5fa' : '#64748b' }} title={lida ? 'Lida' : m.status_entrega === 'delivered' ? 'Entregue' : 'Enviada'}>
      {m.status_entrega === 'sent' ? '✓' : '✓✓'}
    </span>
  )
}

// Texto que o webhook grava quando a mídia chega sem legenda
const ROTULOS_MIDIA = ['📷 Foto', '🎤 Áudio', '🎬 Vídeo', '📄 Documento', 'Figurinha']

function CorpoMensagem({ m }: { m: Mensagem }) {
  const tipo = m.tipo ?? 'texto'
  if (tipo === 'texto') return <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.conteudo}</span>

  const legenda = ROTULOS_MIDIA.includes(m.conteudo) || m.conteudo === m.media_nome ? null : m.conteudo

  if (!m.media_path) {
    // O arquivo é baixado logo após a mensagem ser gravada; depois de um tempo, deu erro
    const recente = Date.now() - new Date(m.criado_em).getTime() < 90_000
    return (
      <span style={{ fontStyle: 'italic', opacity: 0.8 }}>
        {m.conteudo} — {recente ? 'baixando arquivo…' : 'arquivo indisponível'}
      </span>
    )
  }

  const src = `/api/whatsapp/media/${m.id}`
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {(tipo === 'imagem' || tipo === 'figurinha') && (
        <a href={src} target="_blank" rel="noopener noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={m.conteudo} style={{ maxWidth: tipo === 'figurinha' ? 120 : 260, maxHeight: 320, borderRadius: 8, display: 'block' }} />
        </a>
      )}
      {tipo === 'audio' && <audio controls preload="none" src={src} style={{ maxWidth: 260 }} />}
      {tipo === 'video' && <video controls preload="none" src={src} style={{ maxWidth: 280, borderRadius: 8 }} />}
      {tipo === 'documento' && (
        <a href={src} target="_blank" rel="noopener noreferrer" style={{ color: '#93c5fd', textDecoration: 'underline' }}>
          📄 {m.media_nome ?? 'Abrir documento'}
        </a>
      )}
      {legenda && <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{legenda}</span>}
    </div>
  )
}

const STATUS_LABEL: Record<string, string> = { bot: 'Bot', humano: 'Humano', resolvida: 'Resolvida' }
const STATUS_COLOR: Record<string, string> = { bot: '#6ee7b7', humano: '#fcd34d', resolvida: '#94a3b8' }

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

function formatDate(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return formatTime(iso)
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}

/** Cliente que ainda não tem conversa no sistema: a tela mostra uma conversa vazia com este prefixo no id. */
const SEM_CONVERSA = 'nova:'

/** Contato aberto pelo botão de WhatsApp de uma OS: o que pode sair para o cliente e por onde. */
type ContatoAberto = { pedido: ContatoDaOS; conversaId: string; janelaAberta: boolean; aviso: RespostaDoContato['aviso'] }

type Props = {
  /** false enquanto o painel está escondido (modal fechado): não carrega nem escuta o tempo real */
  ativo?: boolean
  /** Pedido vindo do botão de WhatsApp de uma OS: abre a conversa do cliente com o texto do status */
  contato?: ContatoDaOS | null
  /** Mostra o título "Inbox WhatsApp" acima dos filtros (a página usa; o modal tem cabeçalho próprio) */
  titulo?: boolean
  larguraLista?: number
}

/** Caixa de entrada do WhatsApp: lista de conversas + chat. Usada pela página /whatsapp e pelo modal. */
export default function InboxPanel({ ativo = true, contato = null, titulo = false, larguraLista = 320 }: Props) {
  const supabase = createClient()
  // Página e modal podem estar montados juntos; cada instância precisa de canais próprios
  const instancia = useId()
  const [conversas, setConversas] = useState<Conversa[]>([])
  const [selecionada, setSelecionada] = useState<string | null>(null)
  const [mensagens, setMensagens] = useState<Mensagem[]>([])
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [filtro, setFiltro] = useState<FiltroDaCaixa>('todas')
  const [toast, setToast] = useState<string | null>(null)
  const [erroEnvio, setErroEnvio] = useState<string | null>(null)
  const [alterandoAgente, setAlterandoAgente] = useState(false)
  // Conversa aberta pelo botão da OS: pode não estar entre as 50 da lista, ou nem existir ainda
  const [avulsa, setAvulsa] = useState<Conversa | null>(null)
  const [contatoDaOS, setContatoDaOS] = useState<ContatoAberto | null>(null)
  const [erroContato, setErroContato] = useState<{ texto: string; pedido: ContatoDaOS } | null>(null)
  const [enviandoAviso, setEnviandoAviso] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  const conversaAtual = conversas.find(c => c.id === selecionada) ?? (avulsa?.id === selecionada ? avulsa : null)
  const contatoAtual = contatoDaOS && contatoDaOS.conversaId === selecionada ? contatoDaOS : null
  const caminho = contatoAtual ? caminhoDoContato({ janelaAberta: contatoAtual.janelaAberta, temModelo: !!contatoAtual.aviso }) : null

  const carregarConversas = useCallback(async () => {
    const res = await fetch('/api/whatsapp/conversas')
    if (res.ok) setConversas(await res.json())
  }, [])

  const carregarMensagens = useCallback(async (id: string) => {
    const buscar = (campos: string) => supabase
      .from('wa_mensagens')
      .select(campos)
      .eq('conversa_id', id)
      .order('criado_em', { ascending: true })
    let { data, error } = await buscar(CAMPOS_COM_ENTREGA)
    if (error) ({ data, error } = await buscar(CAMPOS_MENSAGEM))
    setMensagens((data as unknown as Mensagem[]) ?? [])
  }, [supabase])

  // A mensagem de mídia chega antes de o servidor terminar de baixar o arquivo.
  // Não depende só do aviso em tempo real: consulta de novo algumas vezes.
  const buscarMidia = useCallback((id: string, tentativa = 0) => {
    const esperas = [3000, 6000, 12000, 30000, 60000]
    setTimeout(async () => {
      const { data } = await supabase.from('wa_mensagens').select(CAMPOS_MENSAGEM).eq('id', id).maybeSingle()
      const atual = data as Mensagem | null
      if (atual?.media_path) {
        setMensagens(prev => prev.map(m => m.id === id ? { ...m, ...atual } : m))
      } else if (tentativa < esperas.length - 1) {
        buscarMidia(id, tentativa + 1)
      } else {
        // Redesenha para trocar "baixando arquivo…" por "arquivo indisponível"
        setMensagens(prev => [...prev])
      }
    }, esperas[tentativa])
  }, [supabase])

  useEffect(() => {
    if (ativo) carregarConversas()
  }, [ativo, carregarConversas])

  const abrirContato = useCallback(async (pedido: ContatoDaOS): Promise<string | null> => {
    setErroContato(null)
    const res = await fetch('/api/whatsapp/os-contato', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ osId: pedido.osId, status: pedido.status }),
    }).catch(() => null)
    if (!res?.ok) {
      const erro = res ? await res.json().catch(() => null) as { error?: string } | null : null
      setSelecionada(null)
      setErroContato({ texto: erro?.error ?? 'Não consegui abrir a conversa deste cliente.', pedido })
      return null
    }
    const r = await res.json() as RespostaDoContato
    const conversa: Conversa = {
      ...(r.conversa ?? {
        id: SEM_CONVERSA + r.cliente.telefone, telefone: r.cliente.telefone, nome_contato: r.cliente.nome,
        status: 'resolvida' as const, atualizado_em: new Date().toISOString(),
      }),
      ultima_mensagem: '', ultima_direcao: 'saida',
    }
    setAvulsa(conversa)
    setSelecionada(conversa.id)
    setErroEnvio(null)
    setContatoDaOS({ pedido, conversaId: conversa.id, janelaAberta: r.janelaAberta, aviso: r.aviso })
    // Dentro das 24 horas o texto do status vai pronto para conferir, editar e enviar
    setTexto(r.janelaAberta ? pedido.mensagem : '')
    return conversa.id
  }, [])

  useEffect(() => {
    if (ativo && contato) abrirContato(contato)
    // Janela fechada: o erro de um pedido antigo não reaparece quando ela for aberta pelo menu
    if (!contato) setErroContato(null)
  }, [ativo, contato, abrirContato])

  useEffect(() => {
    if (!ativo || !selecionada) return
    if (selecionada.startsWith(SEM_CONVERSA)) { setMensagens([]); return }
    carregarMensagens(selecionada)

    const channel = supabase
      .channel(`wa_msgs_${selecionada}_${instancia}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'wa_mensagens', filter: `conversa_id=eq.${selecionada}` }, payload => {
        const nova = payload.new as Mensagem
        setMensagens(prev => prev.some(m => m.id === nova.id) ? prev : [...prev, nova])
        if (nova.tipo && nova.tipo !== 'texto' && !nova.media_path) buscarMidia(nova.id)
        // O cliente escreveu: a janela de 24 horas abriu e o texto livre volta a passar
        if (nova.direcao === 'entrada') setContatoDaOS(c => c && c.conversaId === selecionada ? { ...c, janelaAberta: true } : c)
      })
      // O caminho do arquivo e o estado de entrega chegam em UPDATEs posteriores
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'wa_mensagens', filter: `conversa_id=eq.${selecionada}` }, payload => {
        const atualizada = payload.new as Mensagem
        setMensagens(prev => prev.map(m => m.id === atualizada.id ? { ...m, ...atualizada } : m))
      })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [ativo, selecionada, supabase, instancia, carregarMensagens, buscarMidia])

  // Tempo real para a lista de conversas
  useEffect(() => {
    if (!ativo) return
    const channel = supabase
      .channel(`wa_conversas_inbox_${instancia}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wa_conversas' }, () => {
        carregarConversas()
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [ativo, supabase, instancia, carregarConversas])

  // Aviso de nova mensagem de cliente em conversa com atendimento humano
  useEffect(() => {
    if (!ativo) return
    const channel = supabase
      .channel(`wa_toast_${instancia}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'wa_mensagens' }, async payload => {
        const msg = payload.new as Mensagem & { conversa_id: string }
        if (msg.direcao !== 'entrada') return
        const conv = conversas.find(c => c.id === msg.conversa_id)
        if (conv?.status === 'humano' && conv.id !== selecionada) {
          setToast(`Nova mensagem de ${conv.nome_contato ?? conv.telefone}`)
          setTimeout(() => setToast(null), 4000)
        }
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [ativo, supabase, instancia, conversas, selecionada])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [mensagens])

  async function alternarAgente(conversa: Conversa | null = conversaAtual) {
    if (!conversa || alterandoAgente) return
    setAlterandoAgente(true)
    const res = await fetch('/api/whatsapp/conversas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversaId: conversa.id,
        acao: agentePausado(conversa.agente_pausado_ate) ? 'retomar_agente' : 'pausar_agente',
      }),
    })
    if (!res.ok) {
      const erro = await res.json().catch(() => null) as { error?: string } | null
      setErroEnvio(erro?.error ?? 'Não foi possível alterar o agente nesta conversa.')
    }
    await carregarConversas()
    setAlterandoAgente(false)
  }

  async function enviar() {
    // `enviando` barra o segundo Enter enquanto o primeiro envio ainda não voltou
    if (!texto.trim() || !selecionada || enviando) return
    setEnviando(true)
    const res = await fetch('/api/whatsapp/conversas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversaId: selecionada, acao: 'enviar', texto }),
    })
    setEnviando(false)
    if (!res.ok) {
      // Mantém o texto digitado para a pessoa tentar de novo
      const erro = await res.json().catch(() => null) as { error?: string } | null
      setErroEnvio(erro?.error ?? 'Não foi possível enviar a mensagem.')
      return
    }
    setErroEnvio(null)
    setTexto('')
    setContatoDaOS(null)
    await carregarConversas()
    // A Meta avisa a entrega (ou a falha) segundos depois; recarrega para mostrar o estado
    const conversa = selecionada
    setTimeout(() => carregarMensagens(conversa), 5000)
  }

  /** Envia o modelo aprovado do status da OS (o único jeito de falar com quem não escreveu nas últimas 24 h). */
  async function enviarAviso() {
    if (!contatoAtual || enviandoAviso) return
    const { pedido } = contatoAtual
    setEnviandoAviso(true)
    const res = await fetch('/api/whatsapp/os-contato', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ osId: pedido.osId, status: pedido.status, enviar: true }),
    }).catch(() => null)
    if (!res?.ok) {
      const erro = res ? await res.json().catch(() => null) as { error?: string } | null : null
      setErroEnvio(erro?.error ?? 'Não foi possível enviar o aviso.')
      setEnviandoAviso(false)
      return
    }
    setToast('Aviso enviado ao cliente')
    setTimeout(() => setToast(null), 4000)
    // A conversa pode ter nascido com este envio: abre de novo para pegar a verdadeira e a data do aviso
    const id = await abrirContato(pedido)
    if (id && !id.startsWith(SEM_CONVERSA)) await carregarMensagens(id)
    await carregarConversas()
    setEnviandoAviso(false)
  }

  /** Troca de conversa pela lista. O texto de status preparado para um cliente não acompanha para outro. */
  function selecionar(id: string) {
    if (contatoDaOS && contatoDaOS.conversaId !== id) { setContatoDaOS(null); setTexto('') }
    setSelecionada(id)
    setErroEnvio(null)
  }

  async function resolver() {
    if (!selecionada) return
    await fetch('/api/whatsapp/conversas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversaId: selecionada, acao: 'resolver' }),
    })
    await carregarConversas()
  }

  const conversasFiltradas = conversas.filter(c => noFiltro(c.status, filtro))

  return (
    <div style={{ display: 'flex', flex: 1, minHeight: 0, height: '100%', overflow: 'hidden', fontFamily: "'DM Sans', -apple-system, sans-serif", background: '#0f172a' }}>

      {toast && (
        <div style={{ position: 'fixed', top: 16, right: 16, zIndex: 9999, background: '#166534', color: '#bbf7d0', padding: '10px 16px', borderRadius: 10, fontSize: 13, boxShadow: '0 4px 20px rgba(0,0,0,0.4)' }}>
          <i className="ti ti-brand-whatsapp" style={{ marginRight: 6 }} />
          {toast}
        </div>
      )}

      {/* Painel esquerdo — lista de conversas */}
      <div style={{ width: larguraLista, minWidth: larguraLista, borderRight: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', background: '#1e293b' }}>
        <div style={{ padding: titulo ? '16px 14px 10px' : '10px 12px 8px', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          {titulo && (
            <h2 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 600, color: '#f1f5f9' }}>
              <i className="ti ti-brand-whatsapp" style={{ marginRight: 8, color: '#6ee7b7' }} />
              Inbox WhatsApp
            </h2>
          )}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {FILTROS_DA_CAIXA.map(f => (
              <button
                key={f}
                onClick={() => setFiltro(f)}
                style={{
                  padding: '3px 10px', borderRadius: 20, fontSize: 11, border: 'none', cursor: 'pointer',
                  background: filtro === f ? '#2563eb' : 'rgba(255,255,255,0.07)',
                  color: filtro === f ? '#fff' : '#94a3b8',
                  fontWeight: filtro === f ? 600 : 400,
                }}
              >
                {rotuloDoFiltro(f)}
              </button>
            ))}
          </div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto' }}>
          {conversasFiltradas.length === 0 && (
            <div style={{ padding: 24, textAlign: 'center', color: '#475569', fontSize: 13 }}>
              {textoDeListaVazia(filtro)}
            </div>
          )}
          {conversasFiltradas.map(c => (
            <div
              key={c.id}
              onClick={() => selecionar(c.id)}
              style={{
                padding: '12px 14px', borderBottom: '1px solid rgba(255,255,255,0.05)',
                cursor: 'pointer',
                background: selecionada === c.id ? 'rgba(37,99,235,0.2)' : 'transparent',
                transition: 'background 0.12s',
              }}
              onMouseEnter={e => { if (selecionada !== c.id) (e.currentTarget as HTMLDivElement).style.background = 'rgba(255,255,255,0.04)' }}
              onMouseLeave={e => { if (selecionada !== c.id) (e.currentTarget as HTMLDivElement).style.background = 'transparent' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3, gap: 8 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: '#e2e8f0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.telefone}>{c.nome_contato ?? c.telefone}</span>
                  {c.agente_ligado && c.agente_pausado_ate !== undefined && (() => {
                    const pausado = agentePausado(c.agente_pausado_ate)
                    return (
                      <button
                        onClick={e => { e.stopPropagation(); alternarAgente(c) }}
                        disabled={alterandoAgente}
                        aria-label={pausado ? `Retomar o agente na conversa de ${c.nome_contato ?? c.telefone}` : `Pausar o agente na conversa de ${c.nome_contato ?? c.telefone}`}
                        title={pausado ? 'Agente pausado nesta conversa. Clique para ele voltar a responder.' : 'Agente respondendo nesta conversa. Clique para pausar.'}
                        style={{
                          flexShrink: 0, display: 'flex', alignItems: 'center', gap: 3, padding: '1px 7px', borderRadius: 10, fontSize: 10, fontWeight: 600,
                          cursor: alterandoAgente ? 'wait' : 'pointer',
                          border: `1px solid ${pausado ? 'rgba(148,163,184,0.4)' : 'rgba(110,231,183,0.5)'}`,
                          background: pausado ? 'rgba(148,163,184,0.12)' : 'rgba(16,185,129,0.15)',
                          color: pausado ? '#94a3b8' : '#6ee7b7',
                        }}
                      >
                        <i className={`ti ${pausado ? 'ti-robot-off' : 'ti-robot'}`} style={{ fontSize: 12 }} />
                        {pausado ? 'IA pausada' : 'IA ativa'}
                      </button>
                    )
                  })()}
                </span>
                <span style={{ fontSize: 10, color: '#64748b', flexShrink: 0 }}>{formatDate(c.atualizado_em)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: larguraLista - 140 }}>
                  {c.ultima_direcao === 'saida' ? '→ ' : ''}{c.ultima_mensagem}
                </span>
                <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, background: `${STATUS_COLOR[c.status]}20`, color: STATUS_COLOR[c.status], whiteSpace: 'nowrap', marginLeft: 6 }}>
                  {STATUS_LABEL[c.status]}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Painel direito — chat */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', background: '#0f172a', overflow: 'hidden' }}>
        {!selecionada ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#475569', fontSize: 14 }}>
            {erroContato ? (
              <div style={{ textAlign: 'center', maxWidth: 360, padding: 20, color: '#cbd5e1', fontSize: 13, lineHeight: 1.5 }}>
                <div style={{ marginBottom: 14 }}>{erroContato.texto}</div>
                <a
                  href={linkDoAplicativo(erroContato.pedido.telefone, erroContato.pedido.mensagem)} target="_blank" rel="noopener noreferrer"
                  style={{ display: 'inline-block', padding: '9px 16px', borderRadius: 10, background: '#16a34a', color: '#fff', fontWeight: 600, textDecoration: 'none' }}
                >
                  Abrir no aplicativo
                </a>
              </div>
            ) : (
              <div style={{ textAlign: 'center' }}>
                <i className="ti ti-brand-whatsapp" style={{ fontSize: 48, display: 'block', marginBottom: 12, opacity: 0.3 }} />
                Selecione uma conversa
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Cabeçalho da conversa */}
            <div style={{ padding: '14px 20px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', gap: 12, background: '#1e293b', flexShrink: 0 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#f1f5f9' }}>{conversaAtual?.nome_contato ?? conversaAtual?.telefone}</div>
                <div style={{ fontSize: 11, color: STATUS_COLOR[conversaAtual?.status ?? 'bot'] }}>
                  {STATUS_LABEL[conversaAtual?.status ?? 'bot']}
                  {conversaAtual?.nome_contato && <span style={{ color: '#64748b' }}> · {conversaAtual.telefone}</span>}
                </div>
              </div>
              {conversaAtual && conversaAtual.agente_pausado_ate !== undefined && (() => {
                const ate = conversaAtual.agente_pausado_ate
                const pausado = agentePausado(ate)
                if (!conversaAtual.agente_ligado) {
                  return <span style={{ fontSize: 11, color: '#64748b' }} title="Ligue o chatbot em Configurações → WhatsApp API">Agente desligado</span>
                }
                return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    <span style={{ fontSize: 11, color: pausado ? '#fcd34d' : '#6ee7b7' }}>
                      {!pausado ? 'Agente ativo' : pausaEhManual(ate) ? 'Agente pausado' : `Agente pausado até ${formatTime(ate as string)}`}
                    </span>
                    <button
                      onClick={() => alternarAgente()}
                      disabled={alterandoAgente}
                      title={pausado ? 'O agente volta a responder as próximas mensagens desta conversa' : 'O agente para de responder nesta conversa até você retomar'}
                      style={{
                        padding: '6px 12px', borderRadius: 8, fontSize: 12, cursor: alterandoAgente ? 'wait' : 'pointer',
                        border: `1px solid ${pausado ? 'rgba(110,231,183,0.4)' : 'rgba(252,211,77,0.4)'}`,
                        background: pausado ? 'rgba(16,185,129,0.15)' : 'rgba(245,158,11,0.12)',
                        color: pausado ? '#6ee7b7' : '#fcd34d',
                      }}
                    >
                      {pausado ? '▶ Retomar agente' : '⏸ Pausar agente'}
                    </button>
                  </div>
                )
              })()}
              {conversaAtual?.status !== 'resolvida' && (
                <button
                  onClick={resolver}
                  style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: 'rgba(37,99,235,0.15)', color: '#93c5fd', fontSize: 12, cursor: 'pointer' }}
                >
                  Resolver
                </button>
              )}
            </div>

            {/* Mensagens */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {mensagens.length === 0 && selecionada.startsWith(SEM_CONVERSA) && (
                <div style={{ margin: 'auto', color: '#64748b', fontSize: 13, textAlign: 'center' }}>Ainda não há conversa com este cliente no sistema.</div>
              )}
              {mensagens.map(m => (
                <div
                  key={m.id}
                  style={{
                    alignSelf: m.direcao === 'saida' ? 'flex-end' : 'flex-start',
                    maxWidth: '70%',
                    // Coluna flexível: o balão fica do tamanho do texto mesmo com um aviso mais largo embaixo
                    display: 'flex', flexDirection: 'column',
                    alignItems: m.direcao === 'saida' ? 'flex-end' : 'flex-start',
                  }}
                >
                  <div style={{
                    padding: '8px 12px',
                    borderRadius: m.direcao === 'saida' ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                    background: m.direcao === 'saida' ? '#2563eb' : '#1e293b',
                    color: '#f1f5f9',
                    fontSize: 13,
                    lineHeight: 1.4,
                    border: m.direcao === 'entrada' ? '1px solid rgba(255,255,255,0.08)' : 'none',
                  }}>
                    <CorpoMensagem m={m} />
                  </div>
                  <div style={{ fontSize: 10, color: '#475569', marginTop: 3, textAlign: m.direcao === 'saida' ? 'right' : 'left' }}>
                    {formatTime(m.criado_em)}
                    <StatusEntrega m={m} />
                  </div>
                </div>
              ))}
              <div ref={bottomRef} />
            </div>

            {erroEnvio && (
              <div style={{ padding: '8px 16px', background: '#7f1d1d', color: '#fecaca', fontSize: 12, display: 'flex', justifyContent: 'space-between', gap: 12, flexShrink: 0 }}>
                <span>{erroEnvio}</span>
                <button onClick={() => setErroEnvio(null)} style={{ background: 'none', border: 'none', color: '#fecaca', cursor: 'pointer' }}>×</button>
              </div>
            )}

            {/* Fora das 24 horas: só passa modelo aprovado, ou o aplicativo do celular */}
            {contatoAtual && caminho !== 'texto' && (
              <div style={{ padding: '12px 16px', borderTop: '1px solid rgba(255,255,255,0.08)', background: '#1e293b', color: '#cbd5e1', fontSize: 12.5, lineHeight: 1.5, flexShrink: 0 }}>
                <div>
                  O cliente não escreveu para a loja nas últimas 24 horas. Fora desse prazo o WhatsApp só entrega mensagem aprovada
                  {contatoAtual.aviso ? ', com texto fixo:' : ', e este status não tem uma.'}
                </div>
                {contatoAtual.aviso && (
                  <div style={{ margin: '8px 0', padding: '8px 12px', borderRadius: 10, background: '#0f172a', border: '1px solid rgba(255,255,255,0.1)', color: '#f1f5f9', fontSize: 13, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                    {contatoAtual.aviso.texto}
                  </div>
                )}
                {contatoAtual.aviso?.enviadoEm && (
                  <div style={{ color: '#fcd34d', marginBottom: 8 }}>
                    Este aviso já foi enviado em {new Date(contatoAtual.aviso.enviadoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: contatoAtual.aviso ? 0 : 10 }}>
                  {contatoAtual.aviso && (
                    <button
                      onClick={enviarAviso}
                      disabled={enviandoAviso}
                      style={{ padding: '9px 16px', borderRadius: 10, border: 'none', background: enviandoAviso ? '#334155' : '#2563eb', color: '#fff', fontSize: 13, fontWeight: 600, cursor: enviandoAviso ? 'wait' : 'pointer' }}
                    >
                      {enviandoAviso ? 'Enviando…' : contatoAtual.aviso.enviadoEm ? 'Enviar de novo' : 'Enviar este aviso'}
                    </button>
                  )}
                  <a
                    href={linkDoAplicativo(contatoAtual.pedido.telefone, contatoAtual.pedido.mensagem)} target="_blank" rel="noopener noreferrer"
                    style={{ padding: '9px 16px', borderRadius: 10, border: '1px solid rgba(110,231,183,0.4)', background: 'rgba(16,185,129,0.12)', color: '#6ee7b7', fontSize: 13, fontWeight: 600, textDecoration: 'none' }}
                  >
                    Abrir no aplicativo
                  </a>
                </div>
              </div>
            )}

            {/* Campo de resposta. O texto de status da OS tem várias linhas: Enter envia, Shift+Enter quebra a linha */}
            {(contatoAtual ? caminho === 'texto' : conversaAtual?.status !== 'resolvida') && (
              <div style={{ padding: '12px 16px', borderTop: '1px solid rgba(255,255,255,0.08)', display: 'flex', gap: 8, alignItems: 'flex-end', background: '#1e293b', flexShrink: 0 }}>
                <textarea
                  value={texto}
                  onChange={e => setTexto(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar() } }}
                  placeholder="Digite uma mensagem..."
                  aria-label="Mensagem"
                  rows={Math.min(8, Math.max(1, texto.split('\n').length))}
                  style={{
                    flex: 1, padding: '9px 14px', borderRadius: 10, resize: 'none',
                    background: '#0f172a', border: '1px solid rgba(255,255,255,0.1)',
                    color: '#f1f5f9', fontSize: 13, lineHeight: 1.4, outline: 'none', fontFamily: 'inherit',
                  }}
                />
                <button
                  onClick={enviar}
                  disabled={enviando || !texto.trim()}
                  aria-label="Enviar mensagem"
                  style={{
                    padding: '9px 16px', borderRadius: 10, border: 'none',
                    background: enviando || !texto.trim() ? '#1e293b' : '#2563eb',
                    color: enviando || !texto.trim() ? '#475569' : '#fff',
                    cursor: enviando || !texto.trim() ? 'not-allowed' : 'pointer',
                    fontSize: 13, fontWeight: 600, transition: 'background 0.12s',
                  }}
                >
                  <i className="ti ti-send" />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
