'use client'
// Aba "Entregar" da bancada: entrega rápida pelo número da OS. Confere cliente,
// aparelho e valor, escolhe a forma de pagamento e conclui. QR code de PIX, troco
// e retirada por terceiro ficam na página Entregar dispositivo, no computador.
import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  type FormaRapida, type OsRapida,
  corpoDaEntrega, entregaGravada, finalDoTelefone, lerValor, mudancaDaOS, pediuLogin, podeConcluir, rotuloDeConcluir,
  situacaoParaEntrega, textoDoValor, valorDaOS,
} from '@/lib/bancada/entregaRapida'
import { teclar } from '@/lib/bancada/teclado'
import Teclado from './Teclado'

type Contato = { nome: string | null; telefone: string | null }
type OS = OsRapida & { marca: string | null; modelo: string | null; clientes: Contato | Contato[] | null }
type Mensagem = { texto: string; ok: boolean; entrar?: boolean }
type Registro = { hora: string; numero: number; cliente: string; detalhe: string; ok: boolean }

const AZUL = '#38bdf8'
const COLUNAS = 'id,numero,status,marca,modelo,valor_final,valor_orcamento,desconto,pago,clientes(nome,telefone)'
const LOGIN = 'Faça login no OctaOS neste aparelho.'

const NOME_DO_STATUS: Record<string, string> = {
  aberta: 'Aberta', aguardando_diagnostico: 'Aguardando diagnóstico', em_orcamento: 'Em orçamento',
  aguardando_aprovacao_cliente: 'Aguardando aprovação', em_andamento: 'Em andamento', em_reparo: 'Em reparo',
  aguardando_peca: 'Aguardando peça', aguardando: 'Aguardando', pronta: 'Pronta', entregue: 'Entregue', cancelada: 'Cancelada',
}
const FORMAS: { key: FormaRapida; rotulo: string }[] = [
  { key: 'pix', rotulo: 'Pix (já caiu)' },
  { key: 'debito', rotulo: 'Débito' },
  { key: 'credito', rotulo: 'Crédito' },
  { key: 'dinheiro', rotulo: 'Dinheiro' },
]
const NOME_DA_FORMA: Record<FormaRapida, string> = { pix: 'Pix', debito: 'Débito', credito: 'Crédito', dinheiro: 'Dinheiro' }

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const nomeDoStatus = (s: string) => NOME_DO_STATUS[s] ?? s
const contatoDe = (o: OS): Contato => (Array.isArray(o.clientes) ? o.clientes[0] : o.clientes) ?? { nome: null, telefone: null }
const aparelhoDe = (o: OS) => o.modelo?.trim() || o.marca?.trim() || 'aparelho sem modelo cadastrado'

export default function AbaEntregar({ ativa }: { ativa: boolean }) {
  const supabase = useRef(createClient()).current
  const [numero, setNumero] = useState('')
  const [os, setOs] = useState<OS | null>(null)
  const [valorTexto, setValorTexto] = useState('')
  const [forma, setForma] = useState<FormaRapida | null>(null)
  const [parcelas, setParcelas] = useState(1)
  const [maxParcelas, setMaxParcelas] = useState(10)
  const [ocupado, setOcupado] = useState(false)
  const [mensagem, setMensagem] = useState<Mensagem | null>(null)
  const [historico, setHistorico] = useState<Registro[]>([])
  const campo = useRef<HTMLInputElement>(null)
  // Uma tentativa de concluir ficou sem resposta: a entrega pode ter sido gravada mesmo assim
  const semResposta = useRef(false)

  // Ao abrir a aba, o campo já fica pronto para digitar
  useEffect(() => { if (ativa) campo.current?.focus() }, [ativa])

  useEffect(() => {
    supabase.from('sistema_config').select('valor').eq('chave', 'formas_pgto_taxas').limit(1).then(({ data }) => {
      try {
        const formas = JSON.parse(String(data?.[0]?.valor ?? '[]')) as { key: string; max_parcelas?: number }[]
        const parcelado = formas.find(f => f.key === 'credito_parcela')
        if (parcelado?.max_parcelas && parcelado.max_parcelas >= 1) setMaxParcelas(Math.min(24, parcelado.max_parcelas))
      } catch { /* sem configuração: vale o padrão */ }
    })
  }, [supabase])

  const focar = () => setTimeout(() => campo.current?.focus(), 50)

  function limpar() { semResposta.current = false; setNumero(''); setOs(null); setValorTexto(''); setForma(null); setParcelas(1); focar() }

  async function buscar() {
    const n = Number(numero)
    if (ocupado || !Number.isInteger(n) || n <= 0) return
    setOcupado(true); setMensagem(null)
    try {
      // Sem sessão a consulta volta vazia; melhor dizer que falta o login do que "não existe OS"
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        setMensagem({ texto: LOGIN, ok: false, entrar: true })
      } else {
        const { data, error } = await supabase.from('ordens_servico').select(COLUNAS)
          .eq('numero', n).is('deleted_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle()
        const achada = data as unknown as OS | null
        if (error) {
          setMensagem({ texto: 'Não consegui consultar as ordens de serviço. Tente de novo.', ok: false })
        } else if (!achada) {
          setMensagem({ texto: `Não existe OS nº ${n}.`, ok: false }); setNumero('')
        } else if (situacaoParaEntrega(achada.status) === 'bloqueada') {
          setMensagem({ texto: `A OS nº ${n} já está como "${nomeDoStatus(achada.status)}". Confira o número.`, ok: false }); setNumero('')
        } else {
          semResposta.current = false
          setOs(achada); setValorTexto(textoDoValor(valorDaOS(achada))); setForma(null); setParcelas(1)
        }
      }
    } catch {
      setMensagem({ texto: 'Sem conexão com o sistema. Confira a internet e tente de novo.', ok: false })
    }
    setOcupado(false)
  }

  const jaPaga = os?.pago === true
  const valor = lerValor(valorTexto)
  const semCobranca = jaPaga || valor === 0
  const liberado = !!os && !ocupado && podeConcluir({ status: os.status, jaPaga, valorTexto, forma })

  function registrar(feita: OS, detalhe: string, ok: boolean) {
    setHistorico(h => [{
      hora: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      numero: feita.numero, cliente: contatoDe(feita).nome ?? 'sem cliente cadastrado', detalhe, ok,
    }, ...h].slice(0, 12))
  }

  async function concluir() {
    if (!os || !liberado) return
    setOcupado(true); setMensagem(null)
    let enviando = false
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { setMensagem({ texto: LOGIN, ok: false, entrar: true }); setOcupado(false); return }

      // O cartão pode ter ficado horas na tela: relê a OS e só conclui se nada mudou desde a busca
      const { data, error } = await supabase.from('ordens_servico').select(COLUNAS).eq('id', os.id).is('deleted_at', null).maybeSingle()
      if (error) { setMensagem({ texto: 'Não consegui conferir a OS antes de concluir. Confira a internet e tente de novo.', ok: false }); setOcupado(false); return }
      const atual = data as unknown as OS | null
      const mudanca = mudancaDaOS(os, atual)
      if (mudanca === 'sumiu' || !atual) {
        setMensagem({ texto: `A OS nº ${os.numero} não está mais disponível. Busque de novo.`, ok: false }); limpar()
      } else if (mudanca === 'bloqueada') {
        if (semResposta.current && atual.status === 'entregue') {
          // A tentativa que ficou sem resposta tinha sido gravada
          registrar(os, 'gravada na tentativa anterior', true)
          setMensagem({ texto: `OS ${os.numero} entregue. A tentativa anterior tinha sido gravada; confira o lançamento no caixa.`, ok: true })
        } else {
          setMensagem({ texto: `A OS nº ${os.numero} já está como "${nomeDoStatus(atual.status)}". Não concluí de novo.`, ok: false })
        }
        limpar()
      } else if (mudanca === 'mudou') {
        setOs(atual); setValorTexto(textoDoValor(valorDaOS(atual))); setForma(null); setParcelas(1)
        setMensagem({ texto: 'A OS mudou no sistema depois da busca. Confira os dados e conclua de novo.', ok: false })
      } else {
        enviando = true
        const res = await fetch('/api/os/entregar', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(corpoDaEntrega({ osId: os.id, jaPaga, valorTexto, forma, parcelas, maxParcelas })),
        })
        const json = await res.json().catch(() => null) as { ok?: boolean; error?: string; numero?: number; avisos?: string[] } | null
        if (pediuLogin({ status: res.status, redirected: res.redirected, url: res.url })) {
          setMensagem({ texto: LOGIN, ok: false, entrar: true })
        } else if (entregaGravada(res.ok, json)) {
          const avisos = json?.avisos ?? []
          const detalhe = semCobranca ? (jaPaga ? 'já estava paga' : 'sem cobrança')
            : `${NOME_DA_FORMA[forma!]}${forma === 'credito' && parcelas > 1 ? ` ${parcelas}x` : ''} · ${reais(valor)}`
          setMensagem({ texto: `OS ${os.numero} entregue (${detalhe}).${avisos.length ? ' Atenção: ' + avisos.join(' ') : ''}`, ok: avisos.length === 0 })
          registrar(os, detalhe, avisos.length === 0)
          limpar()
        } else {
          // A OS continua na tela: dá para corrigir e tentar de novo. Erro do servidor pode ter gravado a entrega.
          if (res.status >= 500) semResposta.current = true
          setMensagem({ texto: json?.error ?? 'Não consegui concluir a entrega. Toque em concluir de novo: o sistema confere antes se ela já foi gravada.', ok: false })
        }
      }
    } catch {
      // A resposta se perdeu: a entrega pode ter sido gravada. Repetir é seguro, a OS é relida antes.
      if (enviando) semResposta.current = true
      setMensagem({ texto: 'Sem conexão com o sistema. Toque em concluir de novo: o sistema confere antes se a entrega já foi gravada.', ok: false })
    }
    setOcupado(false)
  }

  const contato = os ? contatoDe(os) : null
  const telefone = contato ? finalDoTelefone(contato.telefone) : ''

  return (
    <>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 13, color: '#94a3b8' }}>Digite o número da OS que o cliente veio retirar.</div>
      </div>

      <form onSubmit={e => { e.preventDefault(); if (!os) buscar() }}>
        <input ref={campo} name="numero-os-entrega" inputMode="none" pattern="[0-9]*" autoComplete="off" enterKeyHint="go" placeholder="Nº da OS"
          value={numero} disabled={ocupado}
          onChange={e => { setNumero(e.target.value.replace(/\D/g, '').slice(0, 7)); setOs(null); setForma(null) }}
          style={{ width: '100%', boxSizing: 'border-box', padding: '18px 12px', borderRadius: 14, border: `2px solid ${AZUL}`, background: '#1e293b', color: '#f8fafc', fontSize: 44, fontWeight: 800, textAlign: 'center', fontFamily: 'inherit', outline: 'none', letterSpacing: 2 }} />

        {!os && (
          <div style={{ marginTop: 12 }}>
            <Teclado cor={AZUL} desabilitado={ocupado} onTecla={t => setNumero(n => teclar(n, t))} />
          </div>
        )}

        {!os && (
          <button type="submit" disabled={ocupado || !numero}
            style={{ width: '100%', marginTop: 12, padding: 16, borderRadius: 14, border: 'none', background: AZUL, color: '#0f172a', fontSize: 19, fontWeight: 800, fontFamily: 'inherit', cursor: 'pointer', opacity: ocupado || !numero ? 0.5 : 1 }}>
            {ocupado ? 'Aguarde…' : 'Buscar OS'}
          </button>
        )}
      </form>

      {os && contato && (
        <>
          <div style={{ background: '#1e293b', border: `2px solid ${AZUL}`, borderRadius: 14, padding: 14 }}>
            <div style={{ fontSize: 13, color: '#94a3b8' }}>OS nº {os.numero} · hoje está como &quot;{nomeDoStatus(os.status)}&quot;</div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{contato.nome ?? 'sem cliente cadastrado'}</div>
            <div style={{ fontSize: 16, color: '#cbd5e1', marginTop: 2 }}>{aparelhoDe(os)}{telefone ? ` · telefone ${telefone}` : ''}</div>
          </div>

          {situacaoParaEntrega(os.status) === 'conferir' && (
            <div role="alert" style={{ background: '#713f12', border: '1px solid #facc15', borderRadius: 12, padding: '10px 14px', fontSize: 15, fontWeight: 600, lineHeight: 1.4 }}>
              ⚠ Esta OS não está como pronta. Confira se o número é este mesmo.
            </div>
          )}

          {jaPaga ? (
            <div style={{ background: '#14532d', border: '1px solid #22c55e', borderRadius: 12, padding: '12px 14px', fontSize: 16, fontWeight: 700 }}>
              Esta OS já está paga. É só concluir a entrega.
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="entrega-rapida-valor" style={{ fontSize: 13, color: '#94a3b8', display: 'block', marginBottom: 6 }}>Valor a cobrar (R$)</label>
                <input id="entrega-rapida-valor" name="entrega-rapida-valor" inputMode="decimal" autoComplete="off" enterKeyHint="done" placeholder="0,00"
                  value={valorTexto} disabled={ocupado}
                  onChange={e => setValorTexto(e.target.value.replace(/[^\d.,]/g, '').slice(0, 12))}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '14px 12px', borderRadius: 14, border: `2px solid ${Number.isNaN(valor) ? '#f87171' : '#334155'}`, background: '#1e293b', color: '#f8fafc', fontSize: 32, fontWeight: 800, textAlign: 'center', fontFamily: 'inherit', outline: 'none' }} />
                {valorTexto.trim() === '' && <div style={{ fontSize: 13, color: '#fca5a5', marginTop: 6 }}>Esta OS está sem valor. Digite quanto foi cobrado.</div>}
                {valor === 0 && <div style={{ fontSize: 13, color: '#94a3b8', marginTop: 6 }}>Com valor zero a OS é concluída sem cobrança.</div>}
              </div>

              {!semCobranca && !Number.isNaN(valor) && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {FORMAS.map(f => {
                    const marcada = forma === f.key
                    return (
                      <button key={f.key} type="button" aria-pressed={marcada} disabled={ocupado}
                        onClick={() => { setForma(f.key); if (f.key !== 'credito') setParcelas(1) }}
                        style={{ padding: '16px 6px', borderRadius: 14, border: `2px solid ${marcada ? AZUL : '#334155'}`, background: marcada ? '#0c4a6e' : 'transparent', color: marcada ? '#f8fafc' : '#cbd5e1', fontSize: 18, fontWeight: 800, fontFamily: 'inherit', cursor: 'pointer' }}>
                        {f.rotulo}
                      </button>
                    )
                  })}
                </div>
              )}

              {forma === 'credito' && !semCobranca && !Number.isNaN(valor) && (
                <div>
                  <label htmlFor="entrega-rapida-parcelas" style={{ fontSize: 13, color: '#94a3b8', display: 'block', marginBottom: 6 }}>Parcelas</label>
                  <select id="entrega-rapida-parcelas" name="entrega-rapida-parcelas" value={parcelas} disabled={ocupado} onChange={e => setParcelas(Number(e.target.value))}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '14px 12px', borderRadius: 14, border: '2px solid #334155', background: '#1e293b', color: '#f8fafc', fontSize: 18, fontWeight: 700, fontFamily: 'inherit' }}>
                    {Array.from({ length: maxParcelas }, (_, i) => i + 1).map(n => (
                      <option key={n} value={n}>{n}x de {reais(valor / n)}</option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
            <button type="button" onClick={() => { setMensagem(null); limpar() }} disabled={ocupado}
              style={{ padding: 16, borderRadius: 14, border: '2px solid #334155', background: 'transparent', color: '#cbd5e1', fontSize: 17, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer' }}>
              Cancelar
            </button>
            <button type="button" onClick={concluir} disabled={!liberado}
              style={{ padding: 16, borderRadius: 14, border: 'none', background: AZUL, color: '#0f172a', fontSize: 17, fontWeight: 800, fontFamily: 'inherit', cursor: liberado ? 'pointer' : 'not-allowed', opacity: liberado ? 1 : 0.45 }}>
              {ocupado ? 'Aguarde…' : rotuloDeConcluir({ jaPaga, valorTexto })}
            </button>
          </div>
        </>
      )}

      {mensagem && (
        <div role="status" style={{ background: mensagem.ok ? '#14532d' : '#7f1d1d', border: `1px solid ${mensagem.ok ? '#22c55e' : '#f87171'}`, borderRadius: 12, padding: '12px 14px', fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>
          {mensagem.ok ? '✓ ' : '⚠ '}{mensagem.texto}
          {mensagem.entrar && (
            <a href="/login" style={{ display: 'block', marginTop: 10, padding: 12, borderRadius: 10, background: '#f8fafc', color: '#0f172a', textAlign: 'center', fontWeight: 800, textDecoration: 'none' }}>Entrar</a>
          )}
        </div>
      )}

      {historico.length > 0 && (
        <div style={{ marginTop: 4 }}>
          <div style={{ fontSize: 12, color: '#64748b', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>Entregue agora</div>
          {historico.map((h, i) => (
            <div key={i} style={{ display: 'flex', gap: 10, padding: '8px 0', borderTop: '1px solid #1e293b', fontSize: 14, alignItems: 'baseline' }}>
              <span style={{ color: '#64748b', width: 44, flexShrink: 0 }}>{h.hora}</span>
              <span style={{ fontWeight: 800, width: 54, flexShrink: 0 }}>{h.numero}</span>
              <span style={{ color: h.ok ? '#cbd5e1' : '#fca5a5', minWidth: 0 }}>{h.cliente} · {h.detalhe}</span>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
