'use client'
// Aba Resultados da página Aprovações: o painel de marketing da loja, pensado para o celular.
// Os números vêm prontos de /api/marketing/resultados (cálculos em src/lib/marketing/resultados.ts).
// Regras de leitura combinadas com a equipe de marketing: 7 dias contra a média das semanas anteriores,
// "<5" nunca vira zero, aviso de poucos dados em vez de conclusão apressada.
import { useEffect, useState } from 'react'
import type { Resultados as Painel, Comparado } from '@/lib/marketing/resultados'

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

const cartao: React.CSSProperties = { background: '#fff', border: `1px solid ${LINHA}`, borderRadius: 14, padding: 14, marginBottom: 12 }
const titulo: React.CSSProperties = { fontSize: 15, fontWeight: 700, margin: 0, color: TINTA }
const legendaTxt: React.CSSProperties = { fontSize: 12.5, color: TINTA3, margin: '4px 0 0', lineHeight: 1.45 }
const celula: React.CSSProperties = { padding: '8px 6px', fontSize: 13.5, borderTop: `1px solid ${LINHA}`, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
const cabeca: React.CSSProperties = { padding: '6px 6px', fontSize: 12, color: TINTA3, fontWeight: 600, textAlign: 'right' }

// ---------- os quatro números do topo ----------

function Numero({ rotulo, valor, detalhe }: { rotulo: string; valor: Comparado; detalhe?: string }) {
  const { atual, media } = valor
  let comparacao = 'ainda sem semanas anteriores para comparar'
  let cor = TINTA3
  if (atual !== null && media !== null) {
    const diferenca = Math.round((atual - media) * 10) / 10
    if (diferenca === 0) comparacao = `igual à média das semanas anteriores (${inteiro(media)})`
    else {
      cor = diferenca > 0 ? '#166534' : '#b91c1c'
      comparacao = `${diferenca > 0 ? '▲' : '▼'} ${inteiro(Math.abs(diferenca))} ${diferenca > 0 ? 'acima' : 'abaixo'} da média das semanas anteriores (${inteiro(media)})`
    }
  }
  return (
    <div style={{ ...cartao, marginBottom: 0, padding: 12 }}>
      <div style={{ fontSize: 12.5, color: TINTA2, fontWeight: 600 }}>{rotulo}</div>
      <div style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.15, margin: '2px 0' }}>{atual === null ? '–' : inteiro(atual)}</div>
      {detalhe && <div style={{ fontSize: 12.5, color: TINTA2 }}>{detalhe}</div>}
      <div style={{ fontSize: 12, color: cor, marginTop: 2, lineHeight: 1.35 }}>{comparacao}</div>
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
  const W = 340, H = 150, E = 38, D = 44, T = 12, B = 22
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
  return (
    <div style={{ maxWidth: 460, marginTop: 8 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Seguidores por dia, de ${serie[0].total} em ${diaMes(serie[0].dia)} a ${serie[ultimo].total} em ${diaMes(serie[ultimo].dia)}`}
        style={{ width: '100%', display: 'block', touchAction: 'pan-y' }}
        onPointerMove={(e) => perto(e.clientX, e.currentTarget)} onPointerDown={(e) => perto(e.clientX, e.currentTarget)} onPointerLeave={() => setSobre(null)}>
        {[minimo, maximo].filter((v, i, a) => a.indexOf(v) === i).map((v) => (
          <g key={v}>
            <line x1={E} x2={W - D} y1={y(v)} y2={y(v)} stroke={LINHA} strokeWidth={1} />
            <text x={E - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill={TINTA3}>{v}</text>
          </g>
        ))}
        {sobre !== null && <line x1={x(sobre)} x2={x(sobre)} y1={T} y2={H - B} stroke="#94a3b8" strokeWidth={1} />}
        <polyline points={serie.map((p, i) => `${x(i)},${y(p.total)}`).join(' ')} fill="none" stroke={SERIES[0].cor} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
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

function GraficoPorTipo({ semanas }: { semanas: Painel['semanas'] }) {
  const [sobre, setSobre] = useState<{ s: number; t: number } | null>(null)
  const W = 340, H = 170, E = 32, D = 6, T = 10, B = 24
  const teto = tetoRedondo(Math.max(1, ...semanas.flatMap((s) => SERIES.map((t) => s[t.chave]))))
  const grupo = (W - E - D) / semanas.length
  const barra = Math.min(24, (grupo - 14 - 4) / 3)
  const y = (v: number) => T + ((teto - v) * (H - T - B)) / teto
  return (
    <div style={{ maxWidth: 460, marginTop: 8 }}>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5, color: TINTA2, marginBottom: 4 }}>
        {SERIES.map((t) => (
          <span key={t.chave} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span aria-hidden style={{ width: 10, height: 10, borderRadius: 2, background: t.cor, display: 'inline-block' }} />{t.nome}
          </span>
        ))}
      </div>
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
        <summary style={{ fontSize: 12.5, color: '#2563eb', cursor: 'pointer' }}>Ver em tabela</summary>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 4 }}>
          <thead><tr><th style={{ ...cabeca, textAlign: 'left' }}>Semana</th>{SERIES.map((t) => <th key={t.chave} style={cabeca}>{t.nome}</th>)}</tr></thead>
          <tbody>
            {semanas.map((s) => (
              <tr key={s.inicio}>
                <td style={{ ...celula, textAlign: 'left' }}>{diaMes(s.inicio)} a {diaMes(s.fim)}{s.dias > 0 && s.dias < 7 ? ` (${s.dias} dias)` : ''}</td>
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
          <th style={{ ...cabeca, textAlign: 'left' }}>{primeira}</th>
          <th style={cabeca}>Stories</th>
          <th style={cabeca}>Alcance (mediana)</th>
          <th style={cabeca}>Saíram</th>
          <th style={cabeca}>Visitas</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => (
          <tr key={l.nome}>
            <td style={{ ...celula, textAlign: 'left', fontWeight: 600 }}>
              {l.nome}
              {l.n > 0 && l.poucos && <div style={{ fontSize: 11.5, color: '#92400e', fontWeight: 500 }}>poucos dados</div>}
            </td>
            <td style={celula}>{l.n}</td>
            <td style={celula}>{l.n === 0 ? '–' : l.abaixoDe5 ? '<5' : inteiro(l.alcanceMediano ?? 0)}</td>
            <td style={celula}>{l.views > 0 ? <>{l.saidas} de {l.views} <span style={{ color: TINTA3 }}>({pct(l.saidas, l.views)}%)</span></> : '–'}</td>
            <td style={celula}>{l.n === 0 ? '–' : l.visitas}</td>
          </tr>
        ))}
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

  if (erro) return <div role="status" style={{ padding: '10px 12px', borderRadius: 10, fontSize: 14, background: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca' }}>{erro}</div>
  if (!painel) return <p style={{ color: TINTA3, fontSize: 14, textAlign: 'center', padding: 24 }}>Carregando…</p>

  const { topo, seguidores, semanas, horarios, servicos, stories, reels, cidades } = painel
  const semColeta = !painel.coletadoEm
  const coleta = painel.coletadoEm
    ? new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', hour: 'numeric', minute: '2-digit' }).format(new Date(painel.coletadoEm)).replace(':', 'h').replace(',', ' às')
    : null

  return (
    <div>
      <p style={{ fontSize: 13, color: TINTA2, margin: '0 0 10px' }}>
        Últimos 7 dias ({diaMes(painel.janela.inicio)} a {diaMes(painel.janela.fim)}), comparados com a média das semanas anteriores.
        {coleta ? ` Instagram lido em ${coleta}; a coleta roda de hora em hora.` : ''}
      </p>
      {semColeta && (
        <div role="status" style={{ padding: '10px 12px', borderRadius: 10, marginBottom: 12, fontSize: 14, background: '#fffbeb', color: '#92400e', border: '1px solid #fde68a' }}>
          A coleta do Instagram ainda não rodou. Os números aparecem até uma hora depois de ela ser ligada.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 12 }}>
        <Numero rotulo="Contatos novos no WhatsApp" valor={topo.contatos} detalhe="números que chamaram pela primeira vez" />
        <Numero rotulo="Ordens de serviço abertas" valor={topo.os} />
        <Numero rotulo="Contas alcançadas no Instagram" valor={topo.alcance}
          detalhe={topo.alcance.somaDosDias ? 'soma dos dias (a mesma pessoa pode contar mais de uma vez)'
            : topo.alcance.naoSeguidoresPct !== null ? `${topo.alcance.naoSeguidoresPct}% não seguem a loja` : undefined} />
        <Numero rotulo="Toques no link do perfil" valor={topo.toques} />
      </div>

      <section style={cartao}>
        <h2 style={titulo}>Seguidores</h2>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
          <span style={{ fontSize: 26, fontWeight: 700 }}>{seguidores.atual ?? '–'}</span>
          <span style={{ fontSize: 13, color: TINTA2 }}>
            {seguidores.saldo7 !== null
              ? `${seguidores.saldo7 > 0 ? '+' : ''}${seguidores.saldo7} em 7 dias (entradas menos saídas)`
              : `${seguidores.novos7} ${seguidores.novos7 === 1 ? 'novo' : 'novos'} em 7 dias`}
          </span>
        </div>
        {seguidores.serie.length >= 2
          ? <GraficoSeguidores serie={seguidores.serie} />
          : <p style={legendaTxt}>O gráfico começa a se formar agora: o total é fotografado uma vez por dia, e o Instagram não informa quantos seguidores havia nos dias passados.</p>}
      </section>

      <section style={cartao}>
        <h2 style={titulo}>Alcance por tipo de conteúdo</h2>
        <p style={legendaTxt}>Contas alcançadas por stories, Reels e posts em cada semana, somando os dias.</p>
        {semanas.some((s) => s.dias > 0) ? <GraficoPorTipo semanas={semanas} /> : <p style={legendaTxt}>Ainda sem dias coletados.</p>}
      </section>

      <section style={cartao}>
        <h2 style={titulo}>Stories por horário</h2>
        <p style={legendaTxt}>Dos últimos 60 dias medidos. “Saíram” soma quem fechou os stories ou pulou para o próximo perfil; “Visitas” são as visitas ao perfil. Só compare horários com 8 ou mais stories em cada.</p>
        <TabelaDeGrupos primeira="Horário" linhas={horarios.map((h) => ({ ...h, nome: h.horario === 'fora' ? 'Fora da grade' : h.horario.replace(':', 'h') }))} />
      </section>

      <section style={cartao}>
        <h2 style={titulo}>Stories por serviço</h2>
        {servicos.length
          ? <TabelaDeGrupos primeira="Serviço" linhas={servicos.map((s) => ({ ...s, nome: s.servico }))} />
          : <p style={legendaTxt}>Ainda sem stories da fila medidos.</p>}
      </section>

      <section style={cartao}>
        <h2 style={titulo}>Reels</h2>
        {reels.length === 0 && <p style={legendaTxt}>Nenhum Reels nos últimos 60 dias.</p>}
        {reels.map((r) => (
          <div key={r.publicadoEm} style={{ borderTop: `1px solid ${LINHA}`, padding: '8px 0', marginTop: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13.5 }}>
              <strong>{quando(r.publicadoEm)}</strong>
              {r.link && <a href={r.link} target="_blank" rel="noreferrer" style={{ color: '#2563eb', fontSize: 13 }}>Ver</a>}
            </div>
            <div style={{ fontSize: 13.5, color: TINTA2, marginTop: 2 }}>
              <strong style={{ color: TINTA }}>{r.alcance}</strong> contas alcançadas · {r.views} visualizações · {inteiro(r.tempoMedioS)} s assistidos em média
            </div>
            <div style={{ fontSize: 13, color: TINTA3 }}>
              {r.compartilhamentos} compartilhamento(s) · {r.salvos} salvo(s) · {r.curtidas} curtida(s) · {r.comentarios} comentário(s)
            </div>
          </div>
        ))}
      </section>

      <section style={cartao}>
        <h2 style={titulo}>Últimos stories</h2>
        {stories.length === 0 && <p style={legendaTxt}>Ainda sem stories medidos. Cada story é medido enquanto está no ar (24 horas).</p>}
        {stories.map((s) => (
          <div key={s.publicadoEm + (s.titulo ?? '')} style={{ borderTop: `1px solid ${LINHA}`, padding: '8px 0', marginTop: 8 }}>
            <div style={{ fontSize: 13.5 }}><strong>{s.titulo ?? 'Postado por fora da fila'}</strong> <span style={{ color: TINTA3 }}>· {quando(s.publicadoEm)}</span></div>
            {s.servico && <div style={{ fontSize: 12.5, color: TINTA3 }}>{s.servico}</div>}
            <div style={{ fontSize: 13.5, color: TINTA2, marginTop: 2 }}>
              {s.poucos
                ? 'Menos de 5 espectadores (o Instagram não informa o número)'
                : <><strong style={{ color: TINTA }}>{s.alcance}</strong> contas · saíram {s.saidas} de {s.views} · avançaram {s.avancou}
                    {s.visitas > 0 ? ` · ${s.visitas} visita(s) ao perfil` : ''}{s.respostas > 0 ? ` · ${s.respostas} resposta(s)` : ''}</>}
            </div>
          </div>
        ))}
      </section>

      {cidades && (
        <section style={cartao}>
          <h2 style={titulo}>De onde são os seguidores</h2>
          <p style={{ fontSize: 13.5, color: TINTA2, margin: '6px 0 0' }}>
            <strong style={{ color: TINTA }}>{cidades.colombo}</strong> em Colombo ({pct(cidades.colombo, cidades.total)}%) ·{' '}
            <strong style={{ color: TINTA }}>{cidades.regiao}</strong> em Curitiba e cidades vizinhas ({pct(cidades.regiao, cidades.total)}%)
          </p>
          <p style={legendaTxt}>Cidades com mais seguidores: {cidades.lista.map((c) => `${c.cidade} (${c.n})`).join(', ')}. O Instagram só informa as principais.</p>
        </section>
      )}
    </div>
  )
}
