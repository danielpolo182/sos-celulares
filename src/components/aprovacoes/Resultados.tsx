'use client'
// Aba Resultados da janela Aprovações: o painel de marketing da loja.
// Os números vêm prontos de /api/marketing/resultados (cálculos em src/lib/marketing/resultados.ts).
// Regras de leitura combinadas com a equipe de marketing: 7 dias contra a média das semanas anteriores,
// "<5" nunca vira zero, aviso de poucos dados em vez de conclusão apressada.
// Arrumação da Duda: docs/marketing/painel/aprovacoes-janela/especificacao.md, seção 5.
import { useEffect, useState } from 'react'
import type { Resultados as Painel, Comparado } from '@/lib/marketing/resultados'
import { compararComMedia, linhaDoReels, linhaDoStory } from '@/lib/marketing/janelaAprovacoes'
import Aviso from './Aviso'

const FUSO = 'America/Sao_Paulo'
// Cores das séries em ordem fixa (paleta conferida para daltonismo): stories, Reels, posts
const SERIES = [
  { chave: 'story' as const, nome: 'Stories', cor: '#2a78d6' },
  { chave: 'reels' as const, nome: 'Reels', cor: '#eb6834' },
  { chave: 'posts' as const, nome: 'Posts', cor: '#1baf7a' },
]
const TINTA = '#0f172a', TINTA2 = '#475569', TINTA3 = '#64748b', LINHA = '#e2e8f0'

const diaMes = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`
const inteiro = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
const pct = (parte: number, todo: number) => (todo > 0 ? Math.round((parte / todo) * 100) : 0)
function quando(iso: string): string {
  const d = new Date(iso.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
  const dia = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, weekday: 'short', day: '2-digit', month: '2-digit' }).format(d)
  const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: 'numeric', minute: '2-digit' }).format(d).replace(':', 'h')
  return `${dia} às ${hora}`
}

const titulo: React.CSSProperties = { fontSize: 14.5, fontWeight: 700, color: TINTA }
const legendaTxt: React.CSSProperties = { fontSize: 12.5, color: TINTA3, marginTop: 4, lineHeight: 1.45 }
const numeros: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' }
const celula: React.CSSProperties = { padding: '8px 0 8px 12px', fontSize: 13.5, borderTop: `1px solid ${LINHA}`, textAlign: 'right', verticalAlign: 'top', whiteSpace: 'nowrap', width: '1%', ...numeros }
const cabeca: React.CSSProperties = { padding: '6px 0 6px 12px', fontSize: 11, color: TINTA3, fontWeight: 600, textAlign: 'right', verticalAlign: 'bottom', textTransform: 'uppercase', letterSpacing: '0.03em', lineHeight: 1.25,
  background: 'transparent', borderBottom: 'none' }   // o globals.css pinta todo <th> de cinza; aqui o cabeçalho é liso
const primeiraColuna: React.CSSProperties = { textAlign: 'left', paddingLeft: 0, width: 'auto', whiteSpace: 'normal' }

function Cartao({ children, coluna }: { children: React.ReactNode; coluna?: boolean }) {
  return <section className="octa-aprov-cartao" data-painel style={coluna ? { display: 'flex', flexDirection: 'column' } : undefined}>{children}</section>
}

// ---------- os quatro números do topo ----------

const COR_DA_COMPARACAO = { acima: '#166534', abaixo: '#b91c1c', neutro: TINTA3 }

function Numero({ rotulo, icone, valor, detalhe, naoSeguem }: { rotulo: string; icone: string; valor: Comparado; detalhe?: string; naoSeguem?: number | null }) {
  const comparacao = compararComMedia(valor)
  return (
    <div className="octa-aprov-cartao" style={{ padding: '14px 14px 12px', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.1, ...numeros }}>{valor.atual === null ? '–' : inteiro(valor.atual)}</span>
        <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: 8, background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <i className={`ti ${icone}`} style={{ fontSize: 16, color: TINTA3 }} />
        </span>
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 600, color: '#334155', marginTop: 6, lineHeight: 1.3 }}>{rotulo}</div>
      {detalhe && <div style={{ fontSize: 12, color: TINTA3, marginTop: 2, lineHeight: 1.35 }}>{detalhe}</div>}
      {typeof naoSeguem === 'number' && (
        <div aria-hidden="true" style={{ height: 6, borderRadius: 3, background: LINHA, marginTop: 6, overflow: 'hidden' }}>
          <div style={{ width: `${Math.min(100, Math.max(0, naoSeguem))}%`, height: '100%', background: TINTA2 }} />
        </div>
      )}
      <div style={{ marginTop: 'auto', paddingTop: 10 }}>
        <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: 8, fontSize: 12, lineHeight: 1.35, color: COR_DA_COMPARACAO[comparacao.tom], fontWeight: comparacao.tom === 'neutro' ? 400 : 600 }}>
          {comparacao.texto}
        </div>
      </div>
    </div>
  )
}

// ---------- gráficos (SVG simples, sem biblioteca) ----------

/** Teto "redondo" para o eixo: o primeiro degrau (1, 2, 2,5, 3, 4, 5, 6, 8) vezes uma potência de 10 que cobre o valor. */
function tetoRedondo(v: number): number {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 2.5, 3, 4, 5, 6, 8, 10].map((m) => m * p).find((t) => t >= v) ?? 10 * p
}

function GraficoSeguidores({ serie }: { serie: { dia: string; total: number }[] }) {
  const [sobre, setSobre] = useState<number | null>(null)
  const W = 340, H = 215, E = 38, D = 44, T = 12, B = 22
  const minimo = Math.min(...serie.map((p) => p.total)), maximo = Math.max(...serie.map((p) => p.total))
  const folga = Math.max(2, Math.ceil((maximo - minimo) * 0.15))
  const y0 = minimo - folga, y1 = maximo + folga
  const x = (i: number) => E + (i * (W - E - D)) / Math.max(1, serie.length - 1)
  const y = (v: number) => T + ((y1 - v) * (H - T - B)) / (y1 - y0)
  const ultimo = serie.length - 1
  const perto = (clientX: number, alvo: SVGSVGElement) => {
    const caixa = alvo.getBoundingClientRect()
    const px = ((clientX - caixa.left) / caixa.width) * W
    let melhor = 0
    serie.forEach((_, i) => { if (Math.abs(x(i) - px) < Math.abs(x(melhor) - px)) melhor = i })
    setSobre(melhor)
  }
  const ponto = sobre ?? ultimo
  const linha = serie.map((p, i) => `${x(i)},${y(p.total)}`).join(' ')
  return (
    <div style={{ maxWidth: 460, width: '100%', marginTop: 'auto', paddingTop: 8 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Seguidores por dia, de ${serie[0].total} em ${diaMes(serie[0].dia)} a ${serie[ultimo].total} em ${diaMes(serie[ultimo].dia)}`}
        style={{ width: '100%', display: 'block', touchAction: 'pan-y' }}
        onPointerMove={(e) => perto(e.clientX, e.currentTarget)} onPointerDown={(e) => perto(e.clientX, e.currentTarget)} onPointerLeave={() => setSobre(null)}>
        {[minimo, maximo].filter((v, i, a) => a.indexOf(v) === i).map((v) => (
          <g key={v}>
            <line x1={E} x2={W - D} y1={y(v)} y2={y(v)} stroke={LINHA} strokeWidth={1} />
            <text x={E - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill={TINTA3}>{v}</text>
          </g>
        ))}
        <polygon points={`${x(0)},${H - B} ${linha} ${x(ultimo)},${H - B}`} fill={SERIES[0].cor} opacity={0.08} />
        {sobre !== null && <line x1={x(sobre)} x2={x(sobre)} y1={T} y2={H - B} stroke="#94a3b8" strokeWidth={1} />}
        <polyline points={linha} fill="none" stroke={SERIES[0].cor} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(ponto)} cy={y(serie[ponto].total)} r={4} fill={SERIES[0].cor} stroke="#fff" strokeWidth={2} />
        {sobre === null && <text x={x(ultimo) + 8} y={y(serie[ultimo].total) + 4} fontSize={12} fontWeight={700} fill={TINTA}>{serie[ultimo].total}</text>}
        <text x={E} y={H - 6} fontSize={11} fill={TINTA3}>{diaMes(serie[0].dia)}</text>
        <text x={W - D} y={H - 6} textAnchor="end" fontSize={11} fill={TINTA3}>{diaMes(serie[ultimo].dia)}</text>
      </svg>
      <div aria-live="polite" style={{ fontSize: 12.5, color: TINTA2, minHeight: 18 }}>
        {sobre !== null ? <><strong style={{ color: TINTA }}>{serie[sobre].total}</strong> seguidores em {diaMes(serie[sobre].dia)}</> : 'Passe o dedo no gráfico para ver cada dia.'}
      </div>
    </div>
  )
}

function LegendaDasSeries() {
  return (
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12.5, color: TINTA2 }}>
      {SERIES.map((t) => (
        <span key={t.chave} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span aria-hidden style={{ width: 10, height: 10, borderRadius: 2, background: t.cor, display: 'inline-block' }} />{t.nome}
        </span>
      ))}
    </div>
  )
}

function GraficoPorTipo({ semanas }: { semanas: Painel['semanas'] }) {
  const [sobre, setSobre] = useState<{ s: number; t: number } | null>(null)
  const W = 340, H = 170, E = 32, D = 6, T = 10, B = 24
  const teto = tetoRedondo(Math.max(1, ...semanas.flatMap((s) => SERIES.map((t) => s[t.chave]))))
  const grupo = (W - E - D) / semanas.length
  const barra = Math.min(24, (grupo - 14 - 4) / 3)
  const y = (v: number) => T + ((teto - v) * (H - T - B)) / teto
  return (
    <div style={{ maxWidth: 460, width: '100%', marginTop: 8 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Alcance por tipo de conteúdo em cada semana; os valores estão na tabela logo abaixo" style={{ width: '100%', display: 'block' }}
        onPointerLeave={() => setSobre(null)}>
        {[0, teto / 2, teto].map((v) => (
          <g key={v}>
            <line x1={E} x2={W - D} y1={y(v)} y2={y(v)} stroke={LINHA} strokeWidth={1} />
            <text x={E - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill={TINTA3}>{inteiro(v)}</text>
          </g>
        ))}
        {semanas.map((s, i) => {
          const x0 = E + i * grupo + (grupo - (barra * 3 + 4)) / 2
          return (
            <g key={s.inicio}>
              {s.dias > 0 && SERIES.map((t, k) => {
                const v = s[t.chave], h = y(0) - y(v), r = Math.min(4, h), bx = x0 + k * (barra + 2)
                const ativo = sobre?.s === i && sobre.t === k
                return (
                  <g key={t.chave} tabIndex={0} role="img" aria-label={`${t.nome}, semana de ${diaMes(s.inicio)}: ${v}`} style={{ outline: 'none' }}
                    onPointerEnter={() => setSobre({ s: i, t: k })} onPointerDown={() => setSobre({ s: i, t: k })} onFocus={() => setSobre({ s: i, t: k })} onBlur={() => setSobre(null)}>
                    {/* área de toque maior que a barra */}
                    <rect x={bx - 1} y={T} width={barra + 2} height={H - T - B} fill="transparent" />
                    {h > 0 && <path d={`M${bx},${y(0)} V${y(v) + r} Q${bx},${y(v)} ${bx + r},${y(v)} H${bx + barra - r} Q${bx + barra},${y(v)} ${bx + barra},${y(v) + r} V${y(0)} Z`}
                      fill={t.cor} opacity={sobre && !ativo ? 0.45 : 1} />}
                  </g>
                )
              })}
              <text x={E + i * grupo + grupo / 2} y={H - 7} textAnchor="middle" fontSize={11} fill={TINTA3}>{s.dias > 0 ? diaMes(s.inicio) : '–'}</text>
            </g>
          )
        })}
      </svg>
      <div aria-live="polite" style={{ fontSize: 12.5, color: TINTA2, minHeight: 18 }}>
        {sobre
          ? <><strong style={{ color: TINTA }}>{semanas[sobre.s][SERIES[sobre.t].chave]}</strong> em {SERIES[sobre.t].nome}, semana de {diaMes(semanas[sobre.s].inicio)} a {diaMes(semanas[sobre.s].fim)}</>
          : 'Cada grupo é uma semana (a data é o primeiro dia). Toque numa barra para ver o valor.'}
      </div>
      <details style={{ marginTop: 6 }}>
        <summary style={{ fontSize: 12.5, color: '#2563eb', cursor: 'pointer', whiteSpace: 'nowrap' }}>Ver em tabela</summary>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 4 }}>
          <thead><tr><th style={{ ...cabeca, ...primeiraColuna }}>Semana</th>{SERIES.map((t) => <th key={t.chave} style={cabeca}>{t.nome}</th>)}</tr></thead>
          <tbody>
            {semanas.map((s) => (
              <tr key={s.inicio}>
                <td style={{ ...celula, ...primeiraColuna }}>{diaMes(s.inicio)} a {diaMes(s.fim)}{s.dias > 0 && s.dias < 7 ? ` (${s.dias} dias)` : ''}</td>
                {SERIES.map((t) => <td key={t.chave} style={celula}>{s.dias > 0 ? s[t.chave] : '–'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}

// ---------- tabelas de grupos de stories ----------

type Grupo = { n: number; alcanceMediano: number | null; abaixoDe5: boolean; saidas: number; views: number; visitas: number; poucos: boolean }

function TabelaDeGrupos({ primeira, linhas }: { primeira: string; linhas: (Grupo & { nome: string })[] }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
      <thead>
        <tr>
          <th style={{ ...cabeca, ...primeiraColuna }}>{primeira}</th>
          <th style={cabeca}>Stories</th>
          <th style={cabeca}>Alcance<br />(mediana)</th>
          <th style={cabeca}>Saídas<br />(das exibições)</th>
          <th style={cabeca}>Visitas</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => {
          const fraco = l.n > 0 && l.poucos        // sinal fraco: os números da linha ficam em cinza
          const cel = fraco ? { ...celula, color: TINTA3 } : celula
          return (
            <tr key={l.nome}>
              <td style={{ ...celula, ...primeiraColuna, fontWeight: 600 }}>
                {l.nome}
                {fraco && (
                  // Largura zero: a etiqueta não alarga a primeira coluna no celular; ela avança por baixo
                  // dos números da linha, onde a segunda linha da célula está vazia
                  <div style={{ width: 0 }}>
                    <span style={{ display: 'inline-block', marginTop: 3, padding: '0 7px', borderRadius: 20, fontSize: 11, fontWeight: 600, lineHeight: 1.6, whiteSpace: 'nowrap',
                      color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a' }}>poucos dados</span>
                  </div>
                )}
              </td>
              <td style={cel}>{l.n}</td>
              <td style={cel}>{l.n === 0 ? '–' : l.abaixoDe5 ? '<5' : inteiro(l.alcanceMediano ?? 0)}</td>
              <td style={cel}>{l.views > 0 ? <>{l.saidas} de {l.views}<div style={{ fontSize: 12, color: TINTA3 }}>({pct(l.saidas, l.views)}%)</div></> : '–'}</td>
              <td style={cel}>{l.n === 0 ? '–' : l.visitas}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// ---------- a aba ----------

export default function Resultados() {
  const [painel, setPainel] = useState<Painel | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    fetch('/api/marketing/resultados', { cache: 'no-store' })
      .then(async (r) => {
        if (r.status === 401) { window.location.href = '/login'; return }
        const j = await r.json().catch(() => ({}))
        if (!vivo) return
        if (!r.ok) setErro(j.error ?? 'Não consegui ler os resultados.')
        else setPainel(j as Painel)
      })
      .catch(() => { if (vivo) setErro('Sem conexão. Tente de novo.') })
    return () => { vivo = false }
  }, [])

  if (erro) return <Aviso tom="erro">{erro}</Aviso>
  if (!painel) return <p role="status" style={{ color: TINTA2, fontSize: 13, textAlign: 'center', padding: 24 }}>Carregando…</p>

  const { topo, seguidores, semanas, horarios, servicos, stories, reels, cidades } = painel
  const coleta = painel.coletadoEm
    ? new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', hour: 'numeric', minute: '2-digit' }).format(new Date(painel.coletadoEm)).replace(':', 'h').replace(',', ' às')
    : null
  const pctColombo = cidades ? pct(cidades.colombo, cidades.total) : 0
  const pctRegiao = cidades ? pct(cidades.regiao, cidades.total) : 0

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '4px 16px', flexWrap: 'wrap', marginBottom: 14 }}>
        <p style={{ fontSize: 13, color: TINTA2 }}>
          <strong style={{ fontSize: 16, fontWeight: 700, color: TINTA }}>Últimos 7 dias</strong>
          {' '}· {diaMes(painel.janela.inicio)} a {diaMes(painel.janela.fim)}, comparados com a média das semanas anteriores
        </p>
        {coleta && (
          <p style={{ fontSize: 12, color: TINTA2 }}>
            <i className="ti ti-clock" style={{ fontSize: 13, marginRight: 4, verticalAlign: '-1px' }} aria-hidden="true" />
            Instagram lido em {coleta}; a coleta roda de hora em hora.
          </p>
        )}
      </div>
      {!painel.coletadoEm && <Aviso tom="atencao">A coleta do Instagram ainda não rodou. Os números aparecem até uma hora depois de ela ser ligada.</Aviso>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 16 }}>
        <Numero rotulo="Contatos novos no WhatsApp" icone="ti-message-circle" valor={topo.contatos} detalhe="números que chamaram pela primeira vez" />
        <Numero rotulo="Ordens de serviço abertas" icone="ti-tool" valor={topo.os} />
        <Numero rotulo="Contas alcançadas no Instagram" icone="ti-eye" valor={topo.alcance}
          naoSeguem={topo.alcance.somaDosDias ? null : topo.alcance.naoSeguidoresPct}
          detalhe={topo.alcance.somaDosDias ? 'soma dos dias (a mesma pessoa pode contar mais de uma vez)'
            : topo.alcance.naoSeguidoresPct !== null ? `${topo.alcance.naoSeguidoresPct}% não seguem a loja` : undefined} />
        <Numero rotulo="Toques no link do perfil" icone="ti-link" valor={topo.toques} />
      </div>

      <div className="octa-aprov-pares">
        <Cartao coluna>
          <h3 style={titulo}>Seguidores</h3>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
            <span style={{ fontSize: 26, fontWeight: 700, ...numeros }}>{seguidores.atual ?? '–'}</span>
            <span style={{ fontSize: 13, color: TINTA2 }}>
              {seguidores.saldo7 !== null
                ? `${seguidores.saldo7 > 0 ? '+' : ''}${seguidores.saldo7} em 7 dias (entradas menos saídas)`
                : `${seguidores.novos7} ${seguidores.novos7 === 1 ? 'novo' : 'novos'} em 7 dias`}
            </span>
          </div>
          {seguidores.serie.length >= 2
            ? <GraficoSeguidores serie={seguidores.serie} />
            : <p style={legendaTxt}>O gráfico começa a se formar agora: o total é fotografado uma vez por dia, e o Instagram não informa quantos seguidores havia nos dias passados.</p>}
        </Cartao>

        <Cartao>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '6px 12px', flexWrap: 'wrap' }}>
            <h3 style={titulo}>Alcance por tipo de conteúdo</h3>
            <LegendaDasSeries />
          </div>
          <p style={legendaTxt}>Contas alcançadas por stories, Reels e posts em cada semana, somando os dias.</p>
          {semanas.some((s) => s.dias > 0) ? <GraficoPorTipo semanas={semanas} /> : <p style={legendaTxt}>Ainda sem dias coletados.</p>}
        </Cartao>
      </div>

      <div className="octa-aprov-pares">
        <Cartao>
          <h3 style={titulo}>Stories por horário</h3>
          <p style={legendaTxt}>Dos últimos 60 dias medidos. “Saídas” são as vezes em que alguém fechou os stories ou deslizou para outra conta, sobre o total de exibições; “Visitas” são as visitas ao perfil.</p>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7, marginTop: 10, padding: '7px 10px', borderRadius: 8, fontSize: 12.5, fontWeight: 500, lineHeight: 1.4,
            background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e' }}>
            <i className="ti ti-info-circle" style={{ fontSize: 15, marginTop: 1, flexShrink: 0 }} aria-hidden="true" />
            Só compare horários com 8 ou mais stories em cada.
          </div>
          <TabelaDeGrupos primeira="Horário" linhas={horarios.map((h) => ({ ...h, nome: h.horario === 'fora' ? 'Fora da grade' : h.horario.replace(':', 'h') }))} />
        </Cartao>

        <Cartao>
          <h3 style={titulo}>Stories por serviço</h3>
          {servicos.length
            ? <TabelaDeGrupos primeira="Serviço" linhas={servicos.map((s) => ({ ...s, nome: s.servico }))} />
            : <p style={legendaTxt}>Ainda sem stories da fila medidos.</p>}
        </Cartao>
      </div>

      <div className="octa-aprov-pares">
        <Cartao>
          <h3 style={titulo}>Reels</h3>
          {reels.length === 0 && <p style={legendaTxt}>Nenhum Reels nos últimos 60 dias.</p>}
          {reels.map((r) => {
            const linha = linhaDoReels(r)
            return (
              <div key={r.publicadoEm} style={{ borderTop: `1px solid ${LINHA}`, padding: '10px 0 2px', marginTop: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13.5 }}>
                  <strong style={{ fontWeight: 600 }}>{quando(r.publicadoEm)}</strong>
                  {r.link && <a href={r.link} target="_blank" rel="noreferrer" style={{ color: '#2563eb', fontSize: 13 }}>Ver</a>}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginTop: 8 }}>
                  {[[r.alcance, 'contas alcançadas'], [r.views, 'visualizações'], [inteiro(r.tempoMedioS), 'segundos assistidos em média']].map(([valor, rotulo]) => (
                    <div key={rotulo}>
                      <div style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.2, ...numeros }}>{valor}</div>
                      <div style={{ fontSize: 12, color: TINTA3, lineHeight: 1.3 }}>{rotulo}</div>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 12.5, marginTop: 8, color: TINTA3 }}>
                  <span style={{ color: '#334155', fontWeight: 600 }}>{linha.fortes}</span> · {linha.fracos}
                </div>
              </div>
            )
          })}
        </Cartao>

        {cidades && (
          <Cartao>
            <h3 style={titulo}>De onde são os seguidores</h3>
            <div aria-hidden="true" style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', background: LINHA, marginTop: 12 }}>
              <div style={{ width: `${pctColombo}%`, background: '#1e293b' }} />
              <div style={{ width: `${pctRegiao}%`, background: '#94a3b8' }} />
            </div>
            {[[cidades.colombo, `em Colombo (${pctColombo}%)`, '#1e293b'], [cidades.regiao, `em Curitiba e cidades vizinhas (${pctRegiao}%)`, '#94a3b8']].map(([n, texto, cor]) => (
              <p key={texto} style={{ fontSize: 13.5, color: TINTA2, marginTop: 8 }}>
                <span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: String(cor), marginRight: 7 }} />
                <strong style={{ color: TINTA, ...numeros }}>{n}</strong> {texto}
              </p>
            ))}
            <p style={{ ...legendaTxt, marginTop: 10 }}>Cidades com mais seguidores: {cidades.lista.map((c) => `${c.cidade} (${c.n})`).join(', ')}. O Instagram só informa as principais.</p>
          </Cartao>
        )}
      </div>

      <Cartao>
        <h3 style={titulo}>Últimos stories</h3>
        {stories.length === 0 && <p style={legendaTxt}>Ainda sem stories medidos. Cada story é medido enquanto está no ar (24 horas).</p>}
        {stories.map((s) => {
          const linha = linhaDoStory(s)
          return (
            <div key={s.publicadoEm + (s.titulo ?? '')} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '2px 16px', flexWrap: 'wrap',
              borderTop: `1px solid ${LINHA}`, padding: '9px 0 1px', marginTop: 9 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>{s.titulo ?? 'Postado por fora da fila'}</div>
                <div style={{ fontSize: 12.5, color: TINTA3 }}>{s.servico ? `${s.servico} · ` : ''}{quando(s.publicadoEm)}</div>
              </div>
              <div style={{ fontSize: 13, color: TINTA2, ...numeros }}>
                {linha.antes}{linha.alcance !== null && <strong style={{ color: TINTA }}>{linha.alcance}</strong>}{linha.resto}
              </div>
            </div>
          )
        })}
      </Cartao>
    </div>
  )
}
