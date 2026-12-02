'use client'
// Janela Aprovações: a fila de publicações do Instagram (o que o programa da loja montou aparece aqui para
// conferir, aprovar, publicar na hora ou descartar) e o painel Resultados, abertos por cima do sistema.
// Quem a abre é o menu lateral (Sidebar.tsx). Regras de fechar, confirmações e frases: src/lib/marketing/janelaAprovacoes.ts.
// Desenho da Duda: docs/marketing/painel/aprovacoes-janela/especificacao.md. Estilos em globals.css (octa-aprov-*).
import { useCallback, useEffect, useRef, useState } from 'react'
import Aviso from './Aviso'
import Resultados from './Resultados'
import {
  EVENTO_APROVACOES_FECHOU, aoPedirParaFechar, confirmacao, etiquetaDaSituacao, fraseDaBarra, mensagemDaAcao,
  type Acao, type Etiqueta, type OrigemDoFechar, type PedidoDeConfirmacao, type Tom,
} from '@/lib/marketing/janelaAprovacoes'

type Servico = { nome?: string; preco?: number | null }
type Item = {
  id: string; titulo: string; situacao: string
  dados: { os?: number; modelo?: string; servicos?: Servico[] } | null
  agendado_para: string | null; publicado_em: string | null; ig_link: string | null; erro: string | null
  atrasado: boolean; video_url: string | null; quadro_url: string | null
}
type Aba = 'aprovar' | 'agendados' | 'publicados' | 'resultados'

const ABAS: { key: Aba; rotulo: string; vazio: [string, string?] }[] = [
  { key: 'aprovar', rotulo: 'Para aprovar', vazio: ['Nada esperando aprovação.', 'Quando um story for montado na loja, ele aparece aqui.'] },
  { key: 'agendados', rotulo: 'Agendados', vazio: ['Nenhuma publicação agendada.'] },
  { key: 'publicados', rotulo: 'Publicados', vazio: ['Nada publicado nos últimos 7 dias.'] },
  { key: 'resultados', rotulo: 'Resultados', vazio: [''] },   // painel de marketing: desenhado por Resultados.tsx, não é lista da fila
]
const reais = (v: number) => 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: v % 1 ? 2 : 0 })

// O voltar do celular fecha a janela: ao abrir, ela deixa uma entrada no histórico do navegador. Fica fora do
// componente porque o React, em desenvolvimento, monta cada componente duas vezes e deixaria duas entradas.
let entradaNoHistorico = false

const CORES_DA_ETIQUETA: Record<Exclude<Etiqueta['tom'], 'falha'>, { cor: string; fundo: string; borda: string }> = {
  verde: { cor: '#166534', fundo: '#f0fdf4', borda: '#bbf7d0' },
  vermelha: { cor: '#991b1b', fundo: '#fef2f2', borda: '#fecaca' },
  ambar: { cor: '#92400e', fundo: '#fffbeb', borda: '#fde68a' },
}

function Situacao({ etiqueta }: { etiqueta: Etiqueta }) {
  if (etiqueta.tom === 'falha') {
    return (
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, marginTop: 8, fontSize: 13, fontWeight: 600, color: '#b91c1c', lineHeight: 1.35 }}>
        <i className={`ti ${etiqueta.icone}`} style={{ fontSize: 15, marginTop: 1, flexShrink: 0 }} aria-hidden="true" />
        <span>{etiqueta.texto}</span>
      </div>
    )
  }
  const c = CORES_DA_ETIQUETA[etiqueta.tom]
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 8, padding: '3px 10px 3px 8px', borderRadius: 20, fontSize: 12.5, fontWeight: 600,
      color: c.cor, background: c.fundo, border: `1px solid ${c.borda}` }}>
      <i className={`ti ${etiqueta.icone}${etiqueta.icone === 'ti-loader-2' ? ' octa-aprov-gira' : ''}`} style={{ fontSize: 14 }} aria-hidden="true" />
      {etiqueta.texto}
    </span>
  )
}

const rotuloDaMidia: React.CSSProperties = {
  position: 'absolute', top: 8, left: 8, padding: '2px 8px', borderRadius: 20, fontSize: 11, fontWeight: 600,
  color: '#fff', background: 'rgba(15,23,42,0.72)', pointerEvents: 'none',
}
const caixaDaMidia: React.CSSProperties = { position: 'relative', flex: 1, maxWidth: 220, aspectRatio: '9 / 16', borderRadius: 10, overflow: 'hidden', background: '#0f172a' }

function Vazio({ icone, frase, detalhe, children }: { icone: string; frase: string; detalhe?: string; children?: React.ReactNode }) {
  return (
    <div style={{ textAlign: 'center', padding: '72px 16px' }}>
      <div style={{ width: 52, height: 52, borderRadius: '50%', background: '#e2e8f0', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
        <i className={`ti ${icone}`} style={{ fontSize: 24, color: '#64748b' }} aria-hidden="true" />
      </div>
      <p style={{ fontSize: 15, fontWeight: 600 }}>{frase}</p>
      {detalhe && <p style={{ fontSize: 13, color: '#475569', marginTop: 4 }}>{detalhe}</p>}
      {children}
    </div>
  )
}

function Carregando() {
  const bloco = (largura: string | number, altura: number): React.CSSProperties => ({ width: largura, height: altura, borderRadius: 6, background: '#e2e8f0' })
  return (
    <div>
      <div className="octa-aprov-grade" aria-hidden="true">
        <div className="octa-aprov-cartao" style={{ padding: 16 }}>
          <div style={bloco('55%', 16)} />
          <div style={{ ...bloco('75%', 12), marginTop: 10 }} />
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <div style={{ ...caixaDaMidia, background: '#e2e8f0' }} />
            <div style={{ ...caixaDaMidia, background: '#e2e8f0' }} />
          </div>
        </div>
      </div>
      <p role="status" style={{ fontSize: 13, color: '#475569', textAlign: 'center', marginTop: 14 }}>Carregando…</p>
    </div>
  )
}

export default function JanelaAprovacoes({ aberta, onFechar }: { aberta: boolean; onFechar: () => void }) {
  // Montada só enquanto aberta: cada abertura começa do zero, na aba Para aprovar
  return aberta ? <Janela onFechar={onFechar} /> : null
}

function Janela({ onFechar }: { onFechar: () => void }) {
  const [aba, setAba] = useState<Aba>('aprovar')
  const [itens, setItens] = useState<Item[]>([])
  const [pendentes, setPendentes] = useState(0)
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [carregando, setCarregando] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState<{ texto: string; tom: Tom } | null>(null)
  const [desligada, setDesligada] = useState(false)
  const [pergunta, setPergunta] = useState<{ pedido: PedidoDeConfirmacao; aoConfirmar: () => void } | null>(null)

  const janela = useRef<HTMLDivElement>(null)
  const caixaDaPergunta = useRef<HTMLDivElement>(null)
  const botaoFechar = useRef<HTMLButtonElement>(null)
  const quemAbriu = useRef<HTMLElement | null>(null)

  const carregar = useCallback(async (qual: Aba) => {
    setCarregando(true)
    try {
      const r = await fetch(`/api/marketing/fila?aba=${qual}`, { cache: 'no-store' })
      if (r.status === 401) { window.location.href = '/login'; return }
      if (r.status === 404) { setDesligada(true); return }
      const j = await r.json()
      if (!r.ok) { setAviso({ texto: j.error ?? 'Não consegui ler a fila.', tom: 'erro' }); return }
      setItens(j.itens ?? [])
      setPendentes(j.pendentes ?? 0)
      setMarcados(new Set())
    } catch {
      setAviso({ texto: 'Sem conexão. Tente de novo.', tom: 'erro' })
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    if (aba === 'resultados') { setItens([]); setMarcados(new Set()); setCarregando(false); return }
    carregar(aba)
  }, [aba, carregar])

  // ---------- fechar ----------

  const fechar = useCallback((peloVoltar = false) => {
    if (!peloVoltar && entradaNoHistorico) {
      entradaNoHistorico = false
      window.history.back()          // tira a entrada que a janela deixou ao abrir
    }
    window.dispatchEvent(new Event(EVENTO_APROVACOES_FECHOU))
    onFechar()
    quemAbriu.current?.focus?.()
  }, [onFechar])

  const pedirParaFechar = useCallback((origem: OrigemDoFechar) => {
    const decisao = aoPedirParaFechar({ origem, marcados: marcados.size, ocupado, confirmacaoAberta: pergunta !== null })
    if (decisao === 'fechar') fechar(origem === 'voltar')
    else if (decisao === 'fechar_confirmacao') setPergunta(null)
    else if (decisao === 'perguntar') setPergunta({ pedido: { tipo: 'fechar', quantos: marcados.size }, aoConfirmar: () => fechar() })
    return decisao
  }, [marcados, ocupado, pergunta, fechar])

  // Os ouvintes do navegador são registrados uma vez; a função atual chega a eles por aqui
  const pedir = useRef(pedirParaFechar)
  useEffect(() => { pedir.current = pedirParaFechar }, [pedirParaFechar])

  useEffect(() => {
    // Quem tinha o foco ao abrir recebe o foco de volta ao fechar. Só vale elemento de fora da janela: em
    // desenvolvimento o React roda este efeito duas vezes, e na segunda o foco já está no X.
    const comFoco = document.activeElement
    if (comFoco instanceof HTMLElement && !janela.current?.contains(comFoco)) quemAbriu.current = comFoco
    botaoFechar.current?.focus()

    const rolagem = document.body.style.overflow
    document.body.style.overflow = 'hidden'       // a página de trás não rola

    const deixarEntrada = () => {
      try { window.history.pushState({ octaAprovacoes: true }, ''); entradaNoHistorico = true } catch { entradaNoHistorico = false }
    }
    if (!entradaNoHistorico) deixarEntrada()

    const aoVoltar = () => {
      if (!entradaNoHistorico) return
      entradaNoHistorico = false                   // o voltar já consumiu a entrada
      if (pedir.current('voltar') !== 'fechar') deixarEntrada()
    }
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); pedir.current('esc'); return }
      if (e.key !== 'Tab') return
      // O foco não sai da janela (nem da confirmação, quando há uma aberta)
      const dentro = caixaDaPergunta.current ?? janela.current
      if (!dentro) return
      const focaveis = [...dentro.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, video[controls], summary, [tabindex="0"]')]
        .filter((el) => el.offsetParent !== null)
      if (!focaveis.length) return
      const primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1], atual = document.activeElement
      if (!dentro.contains(atual)) { e.preventDefault(); primeiro.focus() }
      else if (e.shiftKey && atual === primeiro) { e.preventDefault(); ultimo.focus() }
      else if (!e.shiftKey && atual === ultimo) { e.preventDefault(); primeiro.focus() }
    }
    window.addEventListener('popstate', aoVoltar)
    document.addEventListener('keydown', aoTeclar)
    return () => {
      window.removeEventListener('popstate', aoVoltar)
      document.removeEventListener('keydown', aoTeclar)
      document.body.style.overflow = rolagem
    }
  }, [])

  // Ao abrir uma confirmação, o foco vai para o botão principal dela
  useEffect(() => {
    if (pergunta) caixaDaPergunta.current?.querySelector<HTMLElement>('button:last-of-type')?.focus()
  }, [pergunta])

  // ---------- ações ----------

  async function agir(acao: Acao, ids: string[]) {
    if (!ids.length || ocupado) return
    setOcupado(true)
    setAviso(acao === 'publicar_agora' ? { texto: 'Publicando… pode levar até um minuto.', tom: 'andamento' } : null)
    try {
      const r = await fetch('/api/marketing/fila', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao, ids }),
      })
      const j = await r.json().catch(() => ({}))
      setAviso(r.ok ? mensagemDaAcao(acao, j) : { texto: j.error ?? 'Não deu certo. Tente de novo.', tom: 'erro' })
    } catch {
      setAviso({ texto: 'Sem conexão. Tente de novo.', tom: 'erro' })
    } finally {
      setOcupado(false)
      carregar(aba)
    }
  }
  const publicarAgora = (item: Item) => setPergunta({ pedido: { tipo: 'publicar', titulo: item.titulo }, aoConfirmar: () => agir('publicar_agora', [item.id]) })

  function marcar(id: string) {
    setMarcados((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }

  const selecionaveis = itens.filter((i) => i.situacao === 'pendente' || i.situacao === 'falhou')
  const idsMarcados = [...marcados]
  const marcadosPendentes = itens.filter((i) => marcados.has(i.id) && i.situacao === 'pendente').map((i) => i.id)
  const frase = fraseDaBarra(idsMarcados.length, selecionaveis.length)
  const textoDaPergunta = pergunta ? confirmacao(pergunta.pedido) : null

  return (
    <div className="octa-aprov-veu" onMouseDown={(e) => { if (e.target === e.currentTarget) pedirParaFechar('veu') }}>
      <div ref={janela} className="octa-aprov-janela" role="dialog" aria-modal="true" aria-labelledby="octa-aprov-titulo">
        <header className="octa-aprov-cabecalho">
          <span className="octa-aprov-icone" aria-hidden="true"><i className="ti ti-checklist" /></span>
          <div style={{ minWidth: 0 }}>
            <h2 id="octa-aprov-titulo" className="octa-aprov-titulo">Aprovações</h2>
            <p className="octa-aprov-subtitulo">Publicações da loja no Instagram</p>
          </div>
          <button ref={botaoFechar} type="button" className="octa-aprov-fechar" aria-label="Fechar" disabled={ocupado} onClick={() => pedirParaFechar('x')}>
            <i className="ti ti-x" aria-hidden="true" />
          </button>
        </header>

        {!desligada && (
          <nav className="octa-aprov-abas" role="tablist" aria-label="Seções de Aprovações">
            {ABAS.map((a) => (
              <span key={a.key} style={{ display: 'contents' }}>
                {a.key === 'resultados' && <span className="octa-aprov-fio" aria-hidden="true" />}
                <button type="button" role="tab" className="octa-aprov-aba" aria-selected={aba === a.key} disabled={ocupado}
                  onClick={() => { setAviso(null); setAba(a.key) }}>
                  {a.key === 'resultados' && <i className="ti ti-chart-bar" aria-hidden="true" />}
                  {a.rotulo}
                  {a.key === 'aprovar' && pendentes > 0 && <span className="octa-aprov-contador" aria-label={`${pendentes} esperando aprovação`}>{pendentes}</span>}
                </button>
              </span>
            ))}
          </nav>
        )}

        <div className="octa-aprov-conteudo">
          {desligada ? (
            <Vazio icone="ti-inbox" frase="A fila de aprovação não está ligada para esta loja.">
              <button type="button" className="octa-aprov-botao" style={{ marginTop: 16 }} onClick={() => pedirParaFechar('x')}>Fechar</button>
            </Vazio>
          ) : (
            <>
              {aviso && <Aviso tom={aviso.tom}>{aviso.texto}</Aviso>}
              {aba === 'resultados' && <Resultados />}
              {aba !== 'resultados' && carregando && <Carregando />}
              {aba !== 'resultados' && !carregando && itens.length === 0 && (
                <Vazio icone="ti-inbox" frase={ABAS.find((a) => a.key === aba)!.vazio[0]} detalhe={ABAS.find((a) => a.key === aba)!.vazio[1]} />
              )}

              {aba !== 'resultados' && !carregando && itens.length > 0 && (
                <div className="octa-aprov-grade">
                  {itens.map((item) => {
                    const servicos = (item.dados?.servicos ?? []).filter((s) => s?.nome)
                    const marcavel = aba === 'aprovar'
                    const etiqueta = etiquetaDaSituacao(item)
                    const botoes = (
                      <>
                        {(item.situacao === 'pendente' || item.situacao === 'aprovado') && (
                          <button type="button" className="octa-aprov-botao" disabled={ocupado} onClick={() => publicarAgora(item)}>
                            <i className="ti ti-send" aria-hidden="true" />Publicar agora
                          </button>
                        )}
                        {item.situacao === 'falhou' && (
                          <button type="button" className="octa-aprov-botao" disabled={ocupado} onClick={() => agir('tentar_de_novo', [item.id])}>
                            <i className="ti ti-refresh" aria-hidden="true" />Tentar de novo
                          </button>
                        )}
                        {item.situacao === 'aprovado' && (
                          <button type="button" className="octa-aprov-botao" data-estilo="vazado" disabled={ocupado} onClick={() => agir('cancelar', [item.id])}>Cancelar</button>
                        )}
                        {item.situacao === 'publicado' && item.ig_link && (
                          <a className="octa-aprov-botao" href={item.ig_link} target="_blank" rel="noreferrer">
                            <i className="ti ti-external-link" aria-hidden="true" />Ver no Instagram
                          </a>
                        )}
                      </>
                    )
                    const temBotao = item.situacao === 'pendente' || item.situacao === 'aprovado' || item.situacao === 'falhou' || (item.situacao === 'publicado' && !!item.ig_link)
                    return (
                      <article key={item.id} className="octa-aprov-cartao" data-marcado={marcados.has(item.id)}>
                        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '14px 16px 12px', minHeight: 48, cursor: marcavel ? 'pointer' : 'default' }}>
                          {marcavel && (
                            <input type="checkbox" checked={marcados.has(item.id)} onChange={() => marcar(item.id)} disabled={ocupado}
                              aria-label={`Selecionar ${item.titulo}`} style={{ width: 22, height: 22, margin: 0, accentColor: '#2563eb', flexShrink: 0 }} />
                          )}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <h3 style={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.35 }}>{item.titulo}</h3>
                            {servicos.map((s, k) => (
                              <div key={k} style={{ fontSize: 13, color: '#475569', marginTop: 2 }}>
                                {s.nome}{typeof s.preco === 'number' && <> · <span style={{ color: '#0f172a', fontWeight: 600 }}>{reais(s.preco)}</span></>}
                              </div>
                            ))}
                            {etiqueta && <Situacao etiqueta={etiqueta} />}
                          </div>
                        </label>

                        {(item.video_url || item.quadro_url) && (
                          <div style={{ display: 'flex', gap: 10, padding: '0 16px' }}>
                            {item.video_url && (
                              <div style={caixaDaMidia}>
                                <video src={item.video_url} controls playsInline preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                                <span style={rotuloDaMidia}>Vídeo</span>
                              </div>
                            )}
                            {item.quadro_url && (
                              <a href={item.quadro_url} target="_blank" rel="noreferrer" title="Abrir o último quadro em tamanho grande" style={{ ...caixaDaMidia, display: 'block' }}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={item.quadro_url} alt="Último quadro do vídeo" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                                <span style={rotuloDaMidia}>Último quadro</span>
                                <span aria-hidden="true" style={{ position: 'absolute', right: 8, bottom: 8, width: 28, height: 28, borderRadius: 8, background: 'rgba(15,23,42,0.72)', color: '#fff',
                                  display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  <i className="ti ti-arrows-maximize" style={{ fontSize: 15 }} />
                                </span>
                              </a>
                            )}
                          </div>
                        )}
                        {item.quadro_url && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, margin: '10px 16px 0', padding: '8px 10px', borderRadius: 8, fontSize: 12.5, fontWeight: 500,
                            background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e' }}>
                            <i className="ti ti-alert-triangle" style={{ fontSize: 15, flexShrink: 0 }} aria-hidden="true" />
                            Confira: aparece nome ou tela de cliente?
                          </div>
                        )}

                        {temBotao
                          ? <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, padding: '12px 16px 14px', borderTop: '1px solid #f1f5f9' }}>{botoes}</div>
                          : <div style={{ height: 14 }} />}
                      </article>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {!desligada && aba === 'aprovar' && selecionaveis.length > 0 && (
          <div className="octa-aprov-barra">
            <p className="octa-aprov-barra-frase">{frase.forte && <strong style={{ color: '#0f172a' }}>{frase.forte}</strong>}{frase.resto}</p>
            <button type="button" className="octa-aprov-botao" data-estilo="vazado" disabled={ocupado || idsMarcados.length === 0}
              onClick={() => setPergunta({ pedido: { tipo: 'descartar', quantos: idsMarcados.length }, aoConfirmar: () => agir('descartar', idsMarcados) })}>
              <i className="ti ti-trash" aria-hidden="true" />Descartar
            </button>
            <button type="button" className="octa-aprov-botao" data-estilo="principal" disabled={ocupado || marcadosPendentes.length === 0}
              onClick={() => agir('aprovar', marcadosPendentes)}>
              <i className="ti ti-check" aria-hidden="true" />Aprovar selecionados{marcadosPendentes.length ? ` (${marcadosPendentes.length})` : ''}
            </button>
          </div>
        )}

        {pergunta && textoDaPergunta && (
          <div className="octa-aprov-confirma-veu" onMouseDown={(e) => { if (e.target === e.currentTarget) setPergunta(null) }}>
            <div ref={caixaDaPergunta} className="octa-aprov-confirma" role="alertdialog" aria-modal="true" aria-labelledby="octa-aprov-pergunta" aria-describedby="octa-aprov-pergunta-texto">
              <h3 id="octa-aprov-pergunta" style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.35 }}>{textoDaPergunta.titulo}</h3>
              <p id="octa-aprov-pergunta-texto" style={{ fontSize: 13.5, color: '#475569', marginTop: 6, lineHeight: 1.45 }}>{textoDaPergunta.texto}</p>
              <div className="octa-aprov-confirma-botoes">
                {textoDaPergunta.botoes.map((b) => (
                  <button key={b.rotulo} type="button" className="octa-aprov-botao" data-estilo={b.estilo === 'comum' ? undefined : b.estilo}
                    onClick={() => { const confirmar = pergunta.aoConfirmar; setPergunta(null); if (b.confirma) confirmar() }}>
                    {b.rotulo}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
