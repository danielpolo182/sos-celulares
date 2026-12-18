'use client'
export const dynamic = 'force-dynamic'

import { useState, useEffect, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { formatarCNPJ, formatarCPF, formatarTelefone, validarCNPJ, validarCPF, validarTelefone } from '@/lib/validators'
import { AVISOS, ConfigAvisos, MODELOS_AVISO, lerConfigAvisos, lerListaDeDias } from '@/lib/whatsapp/avisos'
import { ConfigBot, MODELOS_DO_AGENTE, lerConfigBot, lerNumerosDeTeste } from '@/lib/whatsapp/botRegras'
import { LIMITE_MB, TIPO_POR_MIME } from '@/lib/whatsapp/materiais'
import OrcamentoAutomatico from '@/components/whatsapp/OrcamentoAutomatico'
import PixDoAgente from '@/components/whatsapp/PixDoAgente'

// ─── Tipos ────────────────────────────────────────────────
type WaConfig = {
  phone_number_id: string | null
  access_token: string | null
  verify_token: string
  bot_ativo: boolean
  bot_prompt: string
  // Presentes só depois da migração da YCloud
  provedor?: 'meta' | 'ycloud'
  ycloud_api_key?: string | null
  ycloud_webhook_secret?: string | null
  ycloud_numero?: string | null
}

const QUEBRA = String.fromCharCode(10)

// Os campos de credencial são mascarados: sem esta conferência, um valor colado
// no campo errado (o endereço do webhook, por exemplo) passa despercebido.
function erroChaveYCloud(valor: string | null | undefined): string | null {
  if (!valor) return null
  if (/^https?:/i.test(valor) || valor.includes('/')) return 'Isto é um endereço, não a chave. Copie em YCloud → Developers → API key.'
  if (valor.startsWith('whsec_')) return 'Este é o segredo do webhook. A chave fica em YCloud → Developers → API key.'
  // E-mail, senha com símbolos ou texto com espaço: preenchimento automático do navegador, não uma chave
  if (!/^[A-Za-z0-9_-]{16,}$/.test(valor)) return 'Isto não parece uma chave de API. Copie em YCloud → Developers → API key.'
  return null
}

function erroSegredoYCloud(valor: string | null | undefined): string | null {
  if (!valor) return null
  if (/^https?:/i.test(valor)) return 'Isto é o endereço do webhook, não o segredo. Copie o valor "Secret" na lista de Webhooks da YCloud.'
  if (!valor.startsWith('whsec_')) return 'O segredo do webhook começa com "whsec_". Copie o valor "Secret" na lista de Webhooks da YCloud.'
  return null
}

/** Situação de uma credencial cujo valor salvo não é mostrado no campo. */
function EstadoCredencial({ salva, erroDaSalva, nova, erro }: { salva: boolean; erroDaSalva: string | null; nova: string; erro: string | null }) {
  if (nova) return <AvisoCredencial valor={nova} erro={erro} />
  const ok = salva && !erroDaSalva
  return (
    <div style={{ marginTop: 4, fontSize: 11, color: ok ? '#16a34a' : '#dc2626' }}>
      {ok ? '✓ Salva. Deixe o campo vazio para manter.'
        : salva ? '⚠ O valor salvo está em formato inválido. Cole de novo.'
        : '⚠ Ainda não cadastrada.'}
    </div>
  )
}

function AvisoCredencial({ valor, erro }: { valor: string | null | undefined; erro: string | null }) {
  if (!valor) return null
  return (
    <div style={{ marginTop: 4, fontSize: 11, color: erro ? '#dc2626' : '#16a34a' }}>
      {erro ? `⚠ ${erro}` : `✓ ${valor.length} caracteres, formato esperado`}
    </div>
  )
}

type Config = {
  id: string; chave: string; valor: string
  descricao: string | null; categoria: string; versao: number
}
type Qualidade = { id: string; nome: string; cor_hex: string; ordem: number; ativo: boolean }
type NumeracaoConfig = {
  id: string; modulo: string; prefixo: string
  usar_ano: boolean; usar_mes: boolean
  sequencial: number; digitos: number; sufixo: string; reinicio: string
}
type Historico = {
  id: string; chave: string
  valor_anterior: string | null; valor_novo: string
  versao: number; alterado_em: string
  perfis: { nome: string } | null
}

type PixConfig = { mp_access_token: string; mp_webhook_secret: string; ativo: boolean }

type NfeConfigUI = {
  ativo: boolean; token: string; ambiente: string; emitir_automatico: boolean
  csosn_padrao: string; cfop_padrao: string; origem_padrao: string; ncm_padrao: string; natureza_operacao: string
}

type CampoPersonalizado = { id: string; nome: string; tipo: 'texto'|'numero'|'lista'; opcoes: string[]; obrigatorio: boolean; ordem: number; entidade: string }

// ─── Menu lateral com categorias ──────────────────────────
const MENU_GRUPOS = [
  {
    label: 'Loja',
    items: [
      { key: 'loja',        icon: '🏪', label: 'Dados da loja' },
      { key: 'marca',       icon: '🎨', label: 'Marca & Logo' },
      { key: 'impressao',   icon: '🖨', label: 'Impressão' },
      { key: 'assinatura',  icon: '✍️', label: 'Assinatura digital' },
      { key: 'qualidades',  icon: '🏷',  label: 'Qualidades de peças' },
      { key: 'numeracao',   icon: '🔢', label: 'Numeração' },
    ],
  },
  {
    label: 'Gestão',
    items: [
      { key: 'formas_pgto', icon: '💳', label: 'Formas de pagamento' },
      { key: 'pdv_cfg',     icon: '🖥', label: 'PDV' },
      { key: 'rotinas_cfg', icon: '✅', label: 'Rotinas' },
      { key: 'alertas',     icon: '🔔', label: 'Alertas' },
      { key: 'operacional', icon: '⚙️', label: 'Parâmetros' },
    ],
  },
  {
    label: 'Integrações',
    items: [
      { key: 'whatsapp',        icon: '💬', label: 'WhatsApp API' },
      { key: 'pix',             icon: '📱', label: 'PIX / Mercado Pago' },
      { key: 'nfe',             icon: '🧾', label: 'Nota Fiscal (NFC-e)' },
      { key: 'banco_aparelhos', icon: '📲', label: 'Banco de aparelhos' },
    ],
  },
  {
    label: 'Sistema',
    items: [
      { key: 'usuarios',   icon: '👥', label: 'Usuários' },
      { key: 'permissoes', icon: '🔐', label: 'Permissões' },
      { key: 'plano',      icon: '💎', label: 'Meu plano' },
      { key: 'historico',  icon: '📜', label: 'Histórico' },
      { key: 'campos_personalizados', icon: '📋', label: 'Campos personalizados' },
    ],
  },
]

// flat list para compatibilidade com activeMenu
const MENU = MENU_GRUPOS.flatMap(g => g.items)

const MARCAS_SCRAPING = [
  { slug: 'samsung',  label: 'Samsung',  icon: '🔷' },
  { slug: 'motorola', label: 'Motorola', icon: '〽️' },
  { slug: 'xiaomi',   label: 'Xiaomi',   icon: '🟠' },
  { slug: 'apple',    label: 'Apple',    icon: '🍎' },
  { slug: 'realme',   label: 'Realme',   icon: '🟡' },
  { slug: 'asus',     label: 'Asus',     icon: '🔵' },
  { slug: 'nokia',    label: 'Nokia',    icon: '📞' },
  { slug: 'tcl',      label: 'TCL',      icon: '🔴' },
  { slug: 'positivo', label: 'Positivo', icon: '🟢' },
  { slug: 'infinix',  label: 'Infinix',  icon: '⚡' },
]

const CARGOS = ['admin', 'gerente', 'tecnico', 'atendente', 'caixa'] as const
type Cargo = typeof CARGOS[number]

const CARGOS_LOCKED: Cargo[] = ['admin', 'gerente']

const CARGO_LABEL_CFG: Record<string, string> = {
  admin: 'Administrador', gerente: 'Gerente', tecnico: 'Técnico', atendente: 'Atendente', caixa: 'Caixa',
}

const MODULOS_PERM: { key: string; label: string; icon: string }[] = [
  { key: 'dashboard',    label: 'Dashboard',         icon: '📊' },
  { key: 'os',           label: 'Ordens de Serviço', icon: '🔧' },
  { key: 'clientes',     label: 'Clientes',           icon: '👥' },
  { key: 'crm',          label: 'CRM',                icon: '📣' },
  { key: 'pdv',          label: 'PDV / Vendas',       icon: '💳' },
  { key: 'estoque',      label: 'Estoque',            icon: '📦' },
  { key: 'compras',      label: 'Lista de compras',   icon: '🛒' },
  { key: 'contratos',    label: 'Contratos',          icon: '📄' },
  { key: 'aparelhos',    label: 'Compra & Venda',     icon: '📱' },
  { key: 'relatorios',   label: 'Relatórios',         icon: '📈' },
  { key: 'fechamento',   label: 'Fechamento',         icon: '🔒' },
  { key: 'rotinas',      label: 'Rotinas',            icon: '✅' },
  { key: 'configuracoes',label: 'Configurações',      icon: '⚙️' },
]

type PermissaoCargo = { id: string; cargo: string; modulo: string; permitido: boolean }
type UsuarioPerfil = { id: string; nome: string; email: string | null; papel: string; ativo: boolean; created_at: string }

type FormaPgto = {
  key: string; label: string; icone: string
  taxa_pct: number; taxa_fixa: number; ativo: boolean
  parcelavel: boolean; max_parcelas: number
  // taxas individuais por nº de parcelas: { "2": 3.0, "3": 4.0, ... }
  taxas_parcelas?: Record<string, number>
}

// Taxa padrão por parcela para cartão crédito (padrão brasileiro do mercado)
const DEFAULT_TAXAS_PARCELA: Record<string, number> = {
  '2': 3.0, '3': 4.0, '4': 5.0, '5': 6.0, '6': 7.0,
  '7': 8.0, '8': 9.0, '9': 10.0, '10': 11.0, '11': 12.0, '12': 13.0,
}

const FORMAS_PADRAO: FormaPgto[] = [
  { key: 'dinheiro',        label: 'Dinheiro',              icone: '💵', taxa_pct: 0,   taxa_fixa: 0, ativo: true,  parcelavel: false, max_parcelas: 1 },
  { key: 'pix',             label: 'PIX',                   icone: '📱', taxa_pct: 0,   taxa_fixa: 0, ativo: true,  parcelavel: false, max_parcelas: 1 },
  { key: 'debito',          label: 'Cartão Débito',         icone: '💳', taxa_pct: 1.5, taxa_fixa: 0, ativo: true,  parcelavel: false, max_parcelas: 1 },
  { key: 'credito_avista',  label: 'Cartão Crédito à vista',icone: '💳', taxa_pct: 2.5, taxa_fixa: 0, ativo: true,  parcelavel: false, max_parcelas: 1 },
  { key: 'credito_parcela', label: 'Cartão Crédito Parc.',  icone: '💳', taxa_pct: 0,   taxa_fixa: 0, ativo: true,  parcelavel: true,  max_parcelas: 12, taxas_parcelas: DEFAULT_TAXAS_PARCELA },
  { key: 'transferencia',   label: 'Transferência',         icone: '🏦', taxa_pct: 0,   taxa_fixa: 0, ativo: true,  parcelavel: false, max_parcelas: 1 },
  { key: 'cheque',          label: 'Cheque',                icone: '📝', taxa_pct: 0,   taxa_fixa: 0, ativo: false, parcelavel: false, max_parcelas: 1 },
  { key: 'crediario',       label: 'Crediário próprio',     icone: '📋', taxa_pct: 0,   taxa_fixa: 0, ativo: false, parcelavel: true,  max_parcelas: 6,
    taxas_parcelas: { '2': 5.0, '3': 7.0, '4': 9.0, '5': 11.0, '6': 13.0 } },
]

// ─── Estilos base ─────────────────────────────────────────
const inp: React.CSSProperties = {
  width: '100%', padding: '8px 12px',
  border: '1px solid #e2e8f0', borderRadius: 7,
  fontSize: 13, color: '#1e293b', background: '#fff',
  outline: 'none', fontFamily: 'inherit',
}
const lbl: React.CSSProperties = {
  display: 'block', fontSize: 11, fontWeight: 500,
  color: '#64748b', marginBottom: 4,
  textTransform: 'uppercase' as const, letterSpacing: '0.04em',
}
const card: React.CSSProperties = {
  background: '#fff', border: '1px solid #e2e8f0',
  borderRadius: 12, padding: '20px 24px', marginBottom: 14,
}
const sectionTitle: React.CSSProperties = {
  fontSize: 11, fontWeight: 600, color: '#374151',
  textTransform: 'uppercase' as const, letterSpacing: '0.05em',
  marginBottom: 12, paddingBottom: 8, borderBottom: '1px solid #f1f5f9',
}

const MODULOS_NUM: Record<string, string> = {
  os: 'OS', venda: 'Venda', orcamento: 'Orçamento',
  cliente: 'Cliente', produto: 'Produto', fornecedor: 'Fornecedor',
}
const CORES_PADRAO = ['#065f46','#1d4ed8','#92400e','#991b1b','#6b21a8','#0369a1','#374151','#b45309','#166534','#7c2d12']
const WA_VARS = ['{nome}','{modelo}','{numero}','{valor}','{dias}','{defeito}']
const WA_PREVIEW: Record<string,string> = { '{nome}':'João', '{modelo}':'Samsung A32', '{numero}':'42', '{valor}':'180,00', '{dias}':'95', '{defeito}':'Tela quebrada' }
const CONFIG_LABELS: Record<string, string> = {
  'compras_periodo_dias': 'Período padrão da lista de compras',
}

// ─── Componente principal ─────────────────────────────────
export default function ConfiguracoesPage() {
  const supabase = createClient()
  const [acesso, setAcesso] = useState(false)
  const [loading, setLoading] = useState(true)
  const [activeMenu, setActiveMenu] = useState('loja')

  // Dados
  const [configs, setConfigs] = useState<Config[]>([])
  const [qualidades, setQualidades] = useState<Qualidade[]>([])
  const [numeracoes, setNumeracoes] = useState<NumeracaoConfig[]>([])
  const [historico, setHistorico] = useState<Historico[]>([])
  const [logoUrl, setLogoUrl] = useState('')

  // Estado de edição de configs
  const [editando, setEditando] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  // Qualidades
  const [qEditId, setQEditId] = useState<string | null>(null)
  const [qNome, setQNome] = useState('')
  const [qCor, setQCor] = useState('#2563eb')
  const [qSaving, setQSaving] = useState(false)

  // Assinatura
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [assDrawing, setAssDrawing] = useState(false)
  const [assAtual, setAssAtual] = useState('')
  const [assNova, setAssNova] = useState('')
  const [assSaving, setAssSaving] = useState(false)
  const [assSaved, setAssSaved] = useState(false)

  // Usuários
  const [usuarios, setUsuarios] = useState<UsuarioPerfil[]>([])
  const [uModal, setUModal] = useState(false)
  const [uEditId, setUEditId] = useState<string | null>(null)
  const [uNome, setUNome] = useState('')
  const [uEmail, setUEmail] = useState('')
  const [uPapel, setUPapel] = useState<Cargo>('tecnico')
  const [uAtivo, setUAtivo] = useState(true)
  const [uSaving, setUSaving] = useState(false)

  // Permissões
  const [permissoes, setPermissoes] = useState<PermissaoCargo[]>([])
  const [permSaving, setPermSaving] = useState(false)

  // Formas de pagamento
  const [formasPgto, setFormasPgto] = useState<FormaPgto[]>(FORMAS_PADRAO)
  const [formasSaving, setFormasSaving] = useState(false)
  const [formasSaved, setFormasSaved] = useState(false)
  const [waConfig, setWaConfig] = useState<WaConfig | null>(null)
  const [waSaving, setWaSaving] = useState(false)
  const [waMsg, setWaMsg] = useState('')
  const [waYCloudDisponivel, setWaYCloudDisponivel] = useState(false)
  // null enquanto a migração dos avisos não foi rodada
  const [waAvisos, setWaAvisos] = useState<ConfigAvisos | null>(null)
  const [waLembreteDias, setWaLembreteDias] = useState('')
  const [waModeloCopiado, setWaModeloCopiado] = useState('')
  const [waTestando, setWaTestando] = useState(false)
  const [waTeste, setWaTeste] = useState<{ ok: boolean; modelo: string; detalhe: string; falhas: { telefone: string | null; mensagem: string; criado_em: string; status?: string | null }[]; loja?: string } | null>(null)
  // Valores novos colados nos campos de credencial da YCloud; vazios quando não há troca
  const [waChaveNova, setWaChaveNova] = useState('')
  const [waSegredoNovo, setWaSegredoNovo] = useState('')
  // null enquanto a migração das regras do agente não foi rodada
  const [waBot, setWaBot] = useState<ConfigBot | null>(null)
  const [waNumerosTeste, setWaNumerosTeste] = useState('')
  // null enquanto a tabela de materiais do agente não existe
  const [waMateriais, setWaMateriais] = useState<{ id: string; titulo: string; quando_enviar: string; tipo: string; legenda: string | null }[] | null>(null)
  const [matTitulo, setMatTitulo] = useState('')
  const [matQuando, setMatQuando] = useState('')
  const [matLegenda, setMatLegenda] = useState('')
  const [matEnviando, setMatEnviando] = useState(false)
  const [matMsg, setMatMsg] = useState('')
  const matArquivo = useRef<HTMLInputElement>(null)
  // null enquanto a tabela de respostas memorizadas não existe
  const [waMemoria, setWaMemoria] = useState<{ id: string; assunto: string; resposta: string; criado_em: string; valido_ate: string | null }[] | null>(null)
  const [waWabaId, setWaWabaId] = useState('')
  const [waDiag, setWaDiag] = useState<{ ok: boolean; linhas: string[] } | null>(null)
  const [waDiagLoading, setWaDiagLoading] = useState(false)

  async function diagnosticarWa(assinar: boolean) {
    setWaDiagLoading(true); setWaDiag(null)
    try {
      const res = await fetch('/api/whatsapp/diagnostico', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wabaId: waWabaId.trim() || undefined, assinar }),
      })
      const d = await res.json() as {
        numero?: { telefone: string | null; nome: string | null; status: string | null }
        assinatura?: { apps: string[]; assinouAgora: boolean; appAtual: string | null; appAtualAssinado: boolean | null }
        error?: string
      }
      const linhas: string[] = []
      if (d.numero) linhas.push(`Número: ${d.numero.telefone ?? '—'}${d.numero.nome ? ` (${d.numero.nome})` : ''}${d.numero.status ? ` · status ${d.numero.status}` : ''}`)
      const a = d.assinatura
      if (a) {
        if (a.assinouAgora) linhas.push('Pedido de assinatura enviado à Meta.')
        linhas.push(a.apps.length > 0 ? `Apps assinados nesta conta: ${a.apps.join(', ')}` : 'Nenhum app assinado nesta conta.')
        const nomeApp = a.appAtual ? ` ${a.appAtual}` : ' deste token'
        if (a.appAtualAssinado === true) linhas.push(`O app${nomeApp} está assinado: as mensagens recebidas serão entregues.`)
        if (a.appAtualAssinado === false) linhas.push(`O app${nomeApp} NÃO está assinado: a Meta não entrega as mensagens recebidas. Clique em "Assinar app na conta".`)
      } else if (res.ok) {
        linhas.push('Token e número conferem. Informe o ID da conta do WhatsApp para conferir a assinatura do app.')
      }
      if (d.error) linhas.push(`Erro: ${d.error}`)
      // Sem conseguir identificar o app do token, cai no critério antigo (haver algum app assinado)
      const assinaturaOk = !a || (a.appAtualAssinado ?? a.apps.length > 0)
      setWaDiag({ ok: res.ok && assinaturaOk, linhas })
    } catch {
      setWaDiag({ ok: false, linhas: ['Não foi possível falar com o servidor.'] })
    }
    setWaDiagLoading(false)
  }

  // Banco de aparelhos — scraping por marca
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [marcaLoading, setMarcaLoading] = useState<string | null>(null)
  const [marcaResultados, setMarcaResultados] = useState<Record<string, { novos: number; jaExistiam: number; erro?: string }>>({})

  // PIX
  const [pixConfig, setPixConfig] = useState<PixConfig>({ mp_access_token: '', mp_webhook_secret: '', ativo: false })

  // Campos personalizados
  const [camposEntidade, setCamposEntidade] = useState<'produto'|'venda'|'os'|'cliente'>('produto')
  const [listaCampos, setListaCampos] = useState<CampoPersonalizado[]>([])
  const [showModalCampo, setShowModalCampo] = useState(false)
  const [editandoCampo, setEditandoCampo] = useState<CampoPersonalizado | null>(null)
  const [campForm, setCampForm] = useState({ nome: '', tipo: 'texto' as 'texto'|'numero'|'lista', opcoes: '', obrigatorio: false, ordem: 0 })
  const [campSaving, setCampSaving] = useState(false)
  const [pixSaving, setPixSaving] = useState(false)
  const [pixMsg, setPixMsg] = useState('')
  const [pixShowToken, setPixShowToken] = useState(false)
  const [pixShowSecret, setPixShowSecret] = useState(false)
  const [pixManualOpen, setPixManualOpen] = useState(false)

  // Nota Fiscal (NFC-e)
  const [nfeConfig, setNfeConfig] = useState<NfeConfigUI>({
    ativo: false, token: '', ambiente: 'homologacao', emitir_automatico: false,
    csosn_padrao: '102', cfop_padrao: '5102', origem_padrao: '0', ncm_padrao: '', natureza_operacao: 'VENDA AO CONSUMIDOR',
  })
  const [nfeSaving, setNfeSaving] = useState(false)
  const [nfeMsg, setNfeMsg] = useState('')
  const [nfeShowToken, setNfeShowToken] = useState(false)

  // ── Fetch ────────────────────────────────────────────────
  const fetchAll = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      setUserEmail(user.email ?? null)
      const { data: p } = await supabase.from('perfis').select('papel').eq('id', user.id).single()
      setAcesso(!p || ['admin','gerente'].includes(p?.papel))
      // Assinatura atual
      const { data: ass } = await supabase.from('usuario_assinaturas').select('assinatura').eq('usuario_id', user.id).maybeSingle()
      if (ass?.assinatura) setAssAtual(ass.assinatura)
    } else {
      setAcesso(true)
    }
    const [{ data: c }, { data: q }, { data: n }] = await Promise.all([
      // created_at desempata chaves repetidas: a tela e o agente leem a mesma linha
      supabase.from('sistema_config').select('*').order('categoria').order('chave').order('created_at'),
      supabase.from('produto_qualidades').select('*').order('ordem'),
      supabase.from('numeracao_config').select('*').order('modulo'),
    ])
    setConfigs((c ?? []) as Config[])
    setQualidades((q ?? []) as Qualidade[])
    setNumeracoes((n ?? []) as NumeracaoConfig[])
    const waBase = 'phone_number_id, access_token, verify_token, bot_ativo, bot_prompt'
    const waCompleto = await supabase
      .from('wa_config')
      .select(`${waBase}, provedor, ycloud_api_key, ycloud_webhook_secret, ycloud_numero`)
      .single()
    if (!waCompleto.error) {
      setWaYCloudDisponivel(true)
      if (waCompleto.data) setWaConfig(waCompleto.data as WaConfig)
    } else {
      // Banco sem as colunas da YCloud (migração não rodada): a tela segue só com a Meta
      setWaYCloudDisponivel(false)
      const { data: waCfg } = await supabase.from('wa_config').select(waBase).single()
      if (waCfg) setWaConfig(waCfg as WaConfig)
    }
    // Consulta à parte: se a coluna ainda não existir, o resto da tela não é afetado
    const waAv = await supabase.from('wa_config').select('avisos').single()
    if (!waAv.error && waAv.data) {
      const cfgAvisos = lerConfigAvisos(waAv.data.avisos)
      setWaAvisos(cfgAvisos)
      setWaLembreteDias(cfgAvisos.lembrete_dias.join(', '))
    }
    const waBotCfg = await supabase.from('wa_config').select('bot_config').single()
    if (!waBotCfg.error && waBotCfg.data) {
      const cfgBot = lerConfigBot(waBotCfg.data.bot_config)
      setWaBot(cfgBot)
      setWaNumerosTeste(cfgBot.numeros_teste.join(', '))
    }
    const memoria = await supabase.from('wa_conhecimento').select('id, assunto, resposta, criado_em, valido_ate').order('criado_em', { ascending: false }).limit(100)
    if (!memoria.error) setWaMemoria(memoria.data ?? [])
    const materiais = await supabase.from('wa_materiais').select('id, titulo, quando_enviar, tipo, legenda').order('criado_em', { ascending: true })
    if (!materiais.error) setWaMateriais(materiais.data ?? [])
    const { data: pixCfg } = await supabase
      .from('pix_config')
      .select('mp_access_token, mp_webhook_secret, ativo')
      .single()
    if (pixCfg) setPixConfig({
      mp_access_token: pixCfg.mp_access_token ?? '',
      mp_webhook_secret: pixCfg.mp_webhook_secret ?? '',
      ativo: pixCfg.ativo ?? false,
    })
    const { data: nfeCfg } = await supabase
      .from('nfe_config')
      .select('ativo, token, ambiente, emitir_automatico, csosn_padrao, cfop_padrao, origem_padrao, ncm_padrao, natureza_operacao')
      .single()
    if (nfeCfg) setNfeConfig({
      ativo: nfeCfg.ativo ?? false,
      token: nfeCfg.token ?? '',
      ambiente: nfeCfg.ambiente ?? 'homologacao',
      emitir_automatico: nfeCfg.emitir_automatico ?? false,
      csosn_padrao: nfeCfg.csosn_padrao ?? '102',
      cfop_padrao: nfeCfg.cfop_padrao ?? '5102',
      origem_padrao: nfeCfg.origem_padrao ?? '0',
      ncm_padrao: nfeCfg.ncm_padrao ?? '',
      natureza_operacao: nfeCfg.natureza_operacao ?? 'VENDA AO CONSUMIDOR',
    })
    setLoading(false)
  }, [supabase])

  const fetchHistorico = useCallback(async () => {
    const { data } = await supabase
      .from('config_historico')
      .select('*,perfis:usuario_id(nome)')
      .order('alterado_em', { ascending: false })
      .limit(50)
    setHistorico((data ?? []) as unknown as Historico[])
  }, [supabase])

  const fetchUsuarios = useCallback(async () => {
    const { data } = await supabase.from('perfis').select('id,nome,email,papel,ativo,created_at').order('nome')
    setUsuarios((data ?? []) as UsuarioPerfil[])
  }, [supabase])

  const fetchPermissoes = useCallback(async () => {
    const { data } = await supabase.from('permissoes_cargo').select('*')
    setPermissoes((data ?? []) as PermissaoCargo[])
  }, [supabase])

  useEffect(() => { fetchAll() }, [fetchAll])

  // Lê ?menu= da URL no lado do cliente para evitar Suspense no build
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const m = params.get('menu')
    if (m) setActiveMenu(m)
  }, [])
  useEffect(() => { if (activeMenu === 'historico') fetchHistorico() }, [activeMenu, fetchHistorico])
  useEffect(() => { if (activeMenu === 'usuarios') fetchUsuarios() }, [activeMenu, fetchUsuarios])
  useEffect(() => { if (activeMenu === 'permissoes') fetchPermissoes() }, [activeMenu, fetchPermissoes])
  useEffect(() => {
    if (activeMenu === 'formas_pgto') {
      supabase.from('sistema_config').select('valor').eq('chave', 'formas_pgto_taxas').maybeSingle().then(({ data }) => {
        if (data?.valor) {
          try { setFormasPgto(JSON.parse(data.valor)) } catch {}
        }
      })
    }
  }, [activeMenu, supabase])

  useEffect(() => {
    if (activeMenu === 'campos_personalizados') fetchCampos(camposEntidade)
  }, [camposEntidade, activeMenu])

  useEffect(() => {
    if (activeMenu === 'operacional') {
      // Garante que a config compras_periodo_dias existe com default '60'
      const existing = configs.find(c => c.chave === 'compras_periodo_dias')
      if (!existing) {
        supabase.from('sistema_config').upsert({
          chave: 'compras_periodo_dias',
          valor: '60',
          categoria: 'compras',
          descricao: 'Período padrão da lista de compras em dias',
          escopo: 'global',
        }, { onConflict: 'chave' }).then(() => fetchAll())
      }
    }
  }, [activeMenu, configs, supabase, fetchAll])

  useEffect(() => {
    if (activeMenu === 'impressao') {
      const defaultConfigs = [
        { chave: 'recibo_os_formato', valor: 'a4', categoria: 'impressao', descricao: 'Formato do recibo de OS' },
        { chave: 'recibo_pdv_formato', valor: '80mm', categoria: 'impressao', descricao: 'Formato do recibo do PDV' },
        { chave: 'recibo_garantia_formato', valor: '80mm', categoria: 'impressao', descricao: 'Formato do recibo de garantia' },
      ]
      const missingKeys = defaultConfigs.filter(dc => !configs.find(c => c.chave === dc.chave))
      if (missingKeys.length > 0) {
        Promise.all(missingKeys.map(dc =>
          supabase.from('sistema_config').upsert({ ...dc, escopo: 'global' }, { onConflict: 'chave' })
        )).then(() => fetchAll())
      }
    }
  }, [activeMenu, configs, supabase, fetchAll])

  // ── Usuários ─────────────────────────────────────────────
  function abrirUModal(u?: UsuarioPerfil) {
    if (u) { setUEditId(u.id); setUNome(u.nome); setUEmail(u.email ?? ''); setUPapel(u.papel as Cargo); setUAtivo(u.ativo) }
    else { setUEditId(null); setUNome(''); setUEmail(''); setUPapel('tecnico'); setUAtivo(true) }
    setUModal(true)
  }

  const carregarMateriais = useCallback(async () => {
    const res = await supabase.from('wa_materiais').select('id, titulo, quando_enviar, tipo, legenda').order('criado_em', { ascending: true })
    if (!res.error) setWaMateriais(res.data ?? [])
  }, [supabase])

  async function adicionarMaterial() {
    const arquivo = matArquivo.current?.files?.[0]
    if (!arquivo) { setMatMsg('❌ Escolha o arquivo.'); return }
    const tipo = TIPO_POR_MIME[arquivo.type]
    if (!tipo) { setMatMsg('❌ Formato não aceito. Use vídeo MP4, imagem JPG ou PNG, ou PDF.'); return }
    if (arquivo.size > LIMITE_MB[tipo] * 1024 * 1024) { setMatMsg(`❌ O WhatsApp aceita ${tipo} de até ${LIMITE_MB[tipo]} MB; este tem ${(arquivo.size / 1048576).toFixed(1)} MB.`); return }
    if (!matTitulo.trim() || !matQuando.trim()) { setMatMsg('❌ Informe o título e quando o agente deve enviar.'); return }

    const chamar = async (corpo: unknown) => {
      const res = await fetch('/api/whatsapp/materiais', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? `erro ${res.status}`)
      return json as { path?: string; token?: string }
    }

    setMatEnviando(true)
    try {
      setMatMsg('Preparando o envio…')
      const { path, token } = await chamar({ acao: 'preparar', mime: arquivo.type, tamanho: arquivo.size })
      setMatMsg(`Enviando o arquivo (${(arquivo.size / 1048576).toFixed(1)} MB)…`)
      const envio = await supabase.storage.from('wa-media').uploadToSignedUrl(path as string, token as string, arquivo, { contentType: arquivo.type })
      if (envio.error) throw new Error(envio.error.message)
      await chamar({ acao: 'registrar', path, mime: arquivo.type, titulo: matTitulo, quando_enviar: matQuando, legenda: matLegenda })
      setMatTitulo(''); setMatQuando(''); setMatLegenda('')
      if (matArquivo.current) matArquivo.current.value = ''
      setMatMsg('✅ Material cadastrado.')
      await carregarMateriais()
    } catch (e) {
      setMatMsg(`❌ ${e instanceof Error ? e.message : String(e)}`)
    }
    setMatEnviando(false)
  }

  async function removerMaterial(id: string) {
    const res = await fetch(`/api/whatsapp/materiais?id=${id}`, { method: 'DELETE' })
    if (res.ok) setWaMateriais(lista => lista ? lista.filter(m => m.id !== id) : lista)
  }

  async function testarAgente() {
    setWaTestando(true); setWaTeste(null)
    try {
      const res = await fetch('/api/whatsapp/agente/teste')
      const json = await res.json()
      setWaTeste(res.ok ? json : { ok: false, modelo: '', detalhe: json.error ?? `erro ${res.status}`, falhas: [] })
    } catch (e) {
      setWaTeste({ ok: false, modelo: '', detalhe: String(e), falhas: [] })
    }
    setWaTestando(false)
  }

  async function esquecerResposta(id: string) {
    const { error } = await supabase.from('wa_conhecimento').delete().eq('id', id)
    if (!error) setWaMemoria(lista => lista ? lista.filter(m => m.id !== id) : lista)
  }

  async function salvarWaConfig() {
    if (!waConfig) return
    setWaSaving(true); setWaMsg('')
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setWaSaving(false); return }
    const { data: perfil } = await supabase.from('perfis').select('filial_id').eq('id', user.id).single()
    if (!perfil?.filial_id) { setWaMsg('❌ Filial não encontrada'); setWaSaving(false); return }
    // Barra valores que não podem ser um Phone Number ID (ex.: preenchimento automático do navegador)
    if (waConfig.phone_number_id && !/^\d+$/.test(waConfig.phone_number_id)) {
      setWaMsg('❌ O Phone Number ID deve ter só números'); setWaSaving(false); return
    }
    if (waConfig.provedor === 'ycloud' && waConfig.ycloud_numero && !/^\+\d{10,15}$/.test(waConfig.ycloud_numero)) {
      setWaMsg('❌ O número da loja deve estar no formato internacional, ex.: +554192550123'); setWaSaving(false); return
    }
    if (waConfig.provedor === 'ycloud') {
      const erroChave = erroChaveYCloud(waChaveNova)
      const erroSegredo = erroSegredoYCloud(waSegredoNovo)
      if (erroChave) { setWaMsg(`❌ API Key da YCloud: ${erroChave}`); setWaSaving(false); return }
      if (erroSegredo) { setWaMsg(`❌ Segredo do webhook: ${erroSegredo}`); setWaSaving(false); return }
      // Sem o segredo o OctaOS recusa todo evento do WhatsApp; sem a chave, nada é enviado
      if (!waChaveNova && (!waConfig.ycloud_api_key || erroChaveYCloud(waConfig.ycloud_api_key))) { setWaMsg('❌ Falta a API Key da YCloud: sem ela o OctaOS não consegue enviar mensagens.'); setWaSaving(false); return }
      if (!waSegredoNovo && (!waConfig.ycloud_webhook_secret || erroSegredoYCloud(waConfig.ycloud_webhook_secret))) { setWaMsg('❌ Falta o Segredo do webhook: sem ele o OctaOS recusa as mensagens recebidas.'); setWaSaving(false); return }
    }
    const { error } = await supabase.from('wa_config').upsert({
      filial_id: perfil.filial_id,
      phone_number_id: waConfig.phone_number_id || null,
      access_token: waConfig.access_token || null,
      verify_token: waConfig.verify_token,
      bot_ativo: waConfig.bot_ativo,
      bot_prompt: waConfig.bot_prompt,
      ...(waYCloudDisponivel ? {
        provedor: waConfig.provedor ?? 'meta',
        // Credencial só é gravada quando um valor novo foi colado; a que está salva nunca é regravada nem apagada daqui
        ...(waChaveNova ? { ycloud_api_key: waChaveNova } : {}),
        ...(waSegredoNovo ? { ycloud_webhook_secret: waSegredoNovo } : {}),
        ycloud_numero: waConfig.ycloud_numero || null,
      } : {}),
    })
    if (!error && (waChaveNova || waSegredoNovo)) {
      setWaConfig(c => c ? {
        ...c,
        ycloud_api_key: waChaveNova || c.ycloud_api_key,
        ycloud_webhook_secret: waSegredoNovo || c.ycloud_webhook_secret,
      } : c)
      setWaChaveNova(''); setWaSegredoNovo('')
    }
    let erroAvisos = false
    if (!error && waAvisos) {
      const avisos: ConfigAvisos = { ...waAvisos, lembrete_dias: lerListaDeDias(waLembreteDias) }
      const res = await supabase.from('wa_config').update({ avisos }).eq('filial_id', perfil.filial_id)
      erroAvisos = !!res.error
      if (!res.error) { setWaAvisos(avisos); setWaLembreteDias(avisos.lembrete_dias.join(', ')) }
    }
    let erroBot = false
    if (!error && waBot) {
      // lerConfigBot deixa o telefone do responsável só com dígitos
      const bot_config: ConfigBot = lerConfigBot({ ...waBot, numeros_teste: lerNumerosDeTeste(waNumerosTeste) })
      const res = await supabase.from('wa_config').update({ bot_config }).eq('filial_id', perfil.filial_id)
      erroBot = !!res.error
      if (!res.error) { setWaBot(bot_config); setWaNumerosTeste(bot_config.numeros_teste.join(', ')) }
    }
    setWaMsg(
      error ? '❌ Erro ao salvar'
        : erroAvisos ? '❌ Conexão salva, mas os avisos automáticos não foram gravados'
        : erroBot ? '❌ Conexão salva, mas as regras do agente não foram gravadas'
        : '✅ Configurações salvas!'
    )
    setWaSaving(false)
  }

  async function salvarNfeConfig() {
    setNfeSaving(true); setNfeMsg('')
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setNfeSaving(false); return }
    const { data: perfil } = await supabase.from('perfis').select('filial_id').eq('id', user.id).single()
    if (!perfil?.filial_id) { setNfeMsg('❌ Filial não encontrada'); setNfeSaving(false); return }
    const { error } = await supabase.from('nfe_config').upsert({
      filial_id: perfil.filial_id,
      ativo: nfeConfig.ativo,
      token: nfeConfig.token || null,
      ambiente: nfeConfig.ambiente,
      emitir_automatico: nfeConfig.emitir_automatico,
      csosn_padrao: nfeConfig.csosn_padrao || '102',
      cfop_padrao: nfeConfig.cfop_padrao || '5102',
      origem_padrao: nfeConfig.origem_padrao || '0',
      ncm_padrao: nfeConfig.ncm_padrao.replace(/\D/g, '') || null,
      natureza_operacao: nfeConfig.natureza_operacao || 'VENDA AO CONSUMIDOR',
      atualizado_em: new Date().toISOString(),
    })
    setNfeMsg(error ? `❌ Erro ao salvar: ${error.message}` : '✅ Configurações salvas!')
    setNfeSaving(false)
  }

  async function salvarPixConfig() {
    setPixSaving(true)
    setPixMsg('')
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setPixMsg('❌ Não autenticado'); setPixSaving(false); return }
    const { data: perfil } = await supabase.from('perfis').select('filial_id, papel').eq('id', user.id).single()
    if (!perfil?.filial_id) { setPixMsg('❌ Filial não encontrada'); setPixSaving(false); return }
    if (!['admin', 'gerente'].includes(perfil.papel)) { setPixMsg('❌ Apenas admin ou gerente podem alterar'); setPixSaving(false); return }
    const { error } = await supabase.from('pix_config').upsert({
      filial_id: perfil.filial_id,
      mp_access_token: pixConfig.mp_access_token || null,
      mp_webhook_secret: pixConfig.mp_webhook_secret || null,
      ativo: pixConfig.ativo,
    }, { onConflict: 'filial_id' })
    if (error) setPixMsg('❌ Erro ao salvar: ' + error.message)
    else setPixMsg('✅ Configurações PIX salvas!')
    setPixSaving(false)
  }

  async function salvarFormasPgto() {
    setFormasSaving(true); setFormasSaved(false)
    // Tentar update primeiro; se não existir, insert
    const { data: existente } = await supabase
      .from('sistema_config').select('id').eq('chave', 'formas_pgto_taxas').maybeSingle()
    if (existente) {
      await supabase.from('sistema_config')
        .update({ valor: JSON.stringify(formasPgto) })
        .eq('id', existente.id)
    } else {
      await supabase.from('sistema_config').insert({
        chave: 'formas_pgto_taxas', valor: JSON.stringify(formasPgto),
        categoria: 'financeiro', descricao: 'Taxas por forma de pagamento', escopo: 'global',
      })
    }
    setFormasSaving(false); setFormasSaved(true)
    setTimeout(() => setFormasSaved(false), 2000)
  }

  function updateForma(key: string, field: keyof FormaPgto, value: unknown) {
    setFormasPgto(prev => prev.map(f => f.key === key ? { ...f, [field]: value } : f))
  }

  function updateTaxaParcela(key: string, parcelas: number, taxa: number) {
    setFormasPgto(prev => prev.map(f => {
      if (f.key !== key) return f
      const tp = { ...(f.taxas_parcelas ?? {}), [String(parcelas)]: taxa }
      return { ...f, taxas_parcelas: tp }
    }))
  }

  // Garante que taxas_parcelas cobre todas as parcelas até max_parcelas
  function ensureTaxasParcelas(f: FormaPgto): Record<string, number> {
    const tp = { ...(f.taxas_parcelas ?? {}) }
    for (let i = 2; i <= f.max_parcelas; i++) {
      if (tp[String(i)] === undefined) tp[String(i)] = f.taxa_pct || 0
    }
    return tp
  }

  async function salvarUsuario() {
    if (!uNome.trim()) return
    setUSaving(true)
    if (uEditId) {
      await supabase.from('perfis').update({ nome: uNome, papel: uPapel, ativo: uAtivo }).eq('id', uEditId)
    } else {
      // Novo usuário: apenas inserir no perfis (o auth precisa ser criado via Supabase Dashboard ou invite)
      await supabase.from('perfis').insert({ nome: uNome, email: uEmail, papel: uPapel, ativo: uAtivo })
    }
    setUSaving(false); setUModal(false); fetchUsuarios()
  }

  async function toggleUsuarioAtivo(u: UsuarioPerfil) {
    if (CARGOS_LOCKED.includes(u.papel as Cargo)) return
    await supabase.from('perfis').update({ ativo: !u.ativo }).eq('id', u.id)
    fetchUsuarios()
  }

  // ── Permissões ───────────────────────────────────────────
  function getPermitido(cargo: string, modulo: string): boolean {
    if (CARGOS_LOCKED.includes(cargo as Cargo)) return true
    const perm = permissoes.find(p => p.cargo === cargo && p.modulo === modulo)
    return perm ? perm.permitido : true // default: permitido
  }

  async function togglePermissao(cargo: string, modulo: string) {
    if (CARGOS_LOCKED.includes(cargo as Cargo)) return
    setPermSaving(true)
    const atual = getPermitido(cargo, modulo)
    const existing = permissoes.find(p => p.cargo === cargo && p.modulo === modulo)
    if (existing) {
      await supabase.from('permissoes_cargo').update({ permitido: !atual }).eq('id', existing.id)
    } else {
      await supabase.from('permissoes_cargo').insert({ cargo, modulo, permitido: !atual })
    }
    setPermSaving(false)
    fetchPermissoes()
  }

  // ── Helpers de config ────────────────────────────────────
  function getConfig(chave: string) {
    return configs.find(c => c.chave === chave)
  }
  function getVal(chave: string) {
    const c = getConfig(chave)
    if (!c) return ''
    return editando[c.id] !== undefined ? editando[c.id] : c.valor
  }
  function isModified(chave: string) {
    const c = getConfig(chave)
    return c && editando[c.id] !== undefined && editando[c.id] !== c.valor
  }
  function onEdit(chave: string, val: string) {
    const c = getConfig(chave)
    if (c) setEditando(e => ({ ...e, [c.id]: val }))
  }
  function cancelEdit(chave: string) {
    const c = getConfig(chave)
    if (c) setEditando(e => { const n = { ...e }; delete n[c.id]; return n })
  }
  async function salvarConfig(chave: string) {
    const c = getConfig(chave); if (!c) return
    setSaving(chave)
    const { data: { user } } = await supabase.auth.getUser()
    await supabase.from('sistema_config')
      .update({ valor: editando[c.id], atualizado_por: user?.id })
      .eq('id', c.id)
    if (chave === 'recibo_os_formato' || chave === 'recibo_pdv_formato') {
      localStorage.setItem(chave, editando[c.id])
    }
    setSaving(null); setSaved(chave)
    setTimeout(() => setSaved(null), 2000)
    fetchAll()
  }

  // ── Reverter histórico ───────────────────────────────────
  async function reverterConfig(h: Historico) {
    if (!h.valor_anterior) return
    const { data: cfg } = await supabase
      .from('sistema_config').select('id')
      .eq('chave', h.chave).eq('escopo', 'global').single()
    if (!cfg) return
    await supabase.from('sistema_config')
      .update({ valor: h.valor_anterior })
      .eq('id', cfg.id)
    fetchAll(); fetchHistorico()
  }

  // ── Scraping por marca ───────────────────────────────────
  async function scraperMarca(slug: string) {
    setMarcaLoading(slug)
    try {
      const res = await fetch('/api/scraping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ marca: slug }),
      })
      const data = await res.json() as { novos?: number; jaExistiam?: number; erros?: string[]; error?: string }
      if (!res.ok) throw new Error(data.error ?? 'Erro desconhecido')
      setMarcaResultados(prev => ({
        ...prev,
        [slug]: { novos: data.novos ?? 0, jaExistiam: data.jaExistiam ?? 0 },
      }))
    } catch (err) {
      setMarcaResultados(prev => ({
        ...prev,
        [slug]: { novos: 0, jaExistiam: 0, erro: String(err) },
      }))
    } finally {
      setMarcaLoading(null)
    }
  }

  // ── Qualidades ───────────────────────────────────────────
  async function salvarQualidade() {
    if (!qNome.trim()) return
    setQSaving(true)
    if (qEditId) {
      await supabase.from('produto_qualidades').update({ nome: qNome, cor_hex: qCor }).eq('id', qEditId)
    } else {
      const maxOrdem = qualidades.length > 0 ? Math.max(...qualidades.map(q => q.ordem)) + 1 : 1
      await supabase.from('produto_qualidades').insert({ nome: qNome, cor_hex: qCor, ordem: maxOrdem })
    }
    setQSaving(false); setQEditId(null); setQNome(''); setQCor('#2563eb'); fetchAll()
  }
  async function toggleQualidade(q: Qualidade) {
    await supabase.from('produto_qualidades').update({ ativo: !q.ativo }).eq('id', q.id); fetchAll()
  }

  // ── Numeração ────────────────────────────────────────────
  async function salvarNumeracao(n: NumeracaoConfig, field: string, value: any) {
    await supabase.from('numeracao_config').update({ [field]: value }).eq('id', n.id); fetchAll()
  }

  // ── Assinatura ───────────────────────────────────────────
  function assDown(e: React.MouseEvent<HTMLCanvasElement>) {
    setAssDrawing(true)
    const c = canvasRef.current; if (!c) return
    const r = c.getBoundingClientRect()
    const ctx = c.getContext('2d')!
    ctx.beginPath(); ctx.moveTo(e.clientX - r.left, e.clientY - r.top)
  }
  function assMove(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!assDrawing) return
    const c = canvasRef.current; if (!c) return
    const r = c.getBoundingClientRect()
    const ctx = c.getContext('2d')!
    ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2.5; ctx.lineCap = 'round'
    ctx.lineTo(e.clientX - r.left, e.clientY - r.top); ctx.stroke()
  }
  function assUp() {
    setAssDrawing(false)
    setAssNova(canvasRef.current?.toDataURL() ?? '')
  }
  function assLimpar() {
    const c = canvasRef.current; if (!c) return
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    setAssNova('')
  }
  async function assSalvar() {
    if (!assNova) return
    setAssSaving(true)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setAssSaving(false); return }
    await supabase.from('usuario_assinaturas')
      .upsert({ usuario_id: user.id, assinatura: assNova }, { onConflict: 'usuario_id' })
    setAssAtual(assNova); setAssSaving(false); setAssSaved(true)
    setTimeout(() => setAssSaved(false), 2500)
  }

  // ── Campos personalizados ────────────────────────────────
  async function fetchCampos(entidade: 'produto'|'venda'|'os'|'cliente') {
    const res = await fetch(`/api/campos-personalizados?entidade=${entidade}`)
    const d = await res.json()
    setListaCampos(d.campos ?? [])
  }

  async function salvarCampo() {
    setCampSaving(true)
    const opcoesArr = campForm.opcoes.split('\n').map((s: string) => s.trim()).filter(Boolean)
    const body = { entidade: camposEntidade, nome: campForm.nome, tipo: campForm.tipo, opcoes: opcoesArr, obrigatorio: campForm.obrigatorio, ordem: campForm.ordem }
    if (editandoCampo) {
      await fetch(`/api/campos-personalizados/${editandoCampo.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    } else {
      await fetch('/api/campos-personalizados', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    }
    setCampSaving(false)
    setShowModalCampo(false)
    setEditandoCampo(null)
    setCampForm({ nome: '', tipo: 'texto', opcoes: '', obrigatorio: false, ordem: 0 })
    fetchCampos(camposEntidade)
  }

  async function excluirCampo(id: string) {
    if (!confirm('Excluir este campo? Os valores já salvos serão mantidos nos registros existentes.')) return
    await fetch(`/api/campos-personalizados/${id}`, { method: 'DELETE' })
    fetchCampos(camposEntidade)
  }

  // ── Upload de logo ───────────────────────────────────────
  const [logoUploading, setLogoUploading] = useState(false)
  const [logoPreview, setLogoPreview] = useState('')

  async function resizeLogo(file: File): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const img = new Image()
      const url = URL.createObjectURL(file)
      img.onload = () => {
        const MAX_W = 400, MAX_H = 100
        let w = img.naturalWidth, h = img.naturalHeight
        const ratio = Math.min(MAX_W / w, MAX_H / h, 1)
        w = Math.round(w * ratio); h = Math.round(h * ratio)
        const canvas = document.createElement('canvas')
        canvas.width = w; canvas.height = h
        canvas.getContext('2d')!.drawImage(img, 0, 0, w, h)
        URL.revokeObjectURL(url)
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('canvas failed')), 'image/png')
      }
      img.onerror = reject
      img.src = url
    })
  }

  async function uploadLogo(file: File) {
    setLogoUploading(true)
    try {
      const blob = await resizeLogo(file)
      const preview = URL.createObjectURL(blob)
      setLogoPreview(preview)
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const path = `logos/${user.id}.png`
      const { error } = await supabase.storage.from('produto-fotos').upload(path, blob, { upsert: true, contentType: 'image/png' })
      if (error) { alert('Erro ao enviar logo: ' + error.message); return }
      const { data: urlData } = supabase.storage.from('produto-fotos').getPublicUrl(path)
      setLogoUrl(urlData.publicUrl)
      const c = getConfig('loja_logo_url')
      if (c) {
        await supabase.from('sistema_config').update({ valor: urlData.publicUrl }).eq('id', c.id)
        fetchAll()
      }
    } finally {
      setLogoUploading(false)
    }
  }

  async function deleteLogo() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    await supabase.storage.from('produto-fotos').remove([`logos/${user.id}.png`])
    const c = getConfig('loja_logo_url')
    if (c) await supabase.from('sistema_config').update({ valor: '' }).eq('id', c.id)
    setLogoUrl(''); setLogoPreview('')
    fetchAll()
  }

  // ─── Render de campos (funções, não componentes — evita remount) ───────────
  const renderField = (chave: string, type = 'text', options?: { v: string; l: string }[]) => {
    const c = getConfig(chave)
    if (!c) return null
    const val = getVal(chave)
    const modified = isModified(chave)

    // Formatação e validação automática por tipo de campo
    const isCNPJ = chave.includes('cnpj')
    const isCPF  = chave.includes('cpf')
    const isTel  = chave.includes('telefone') || chave.includes('whatsapp') || chave.includes('celular')

    function handleChange(raw: string) {
      let formatted = raw
      if (isCNPJ)      formatted = formatarCNPJ(raw)
      else if (isCPF)  formatted = formatarCPF(raw)
      else if (isTel)  formatted = formatarTelefone(raw)
      onEdit(chave, formatted)
    }

    let validationError = ''
    if (val) {
      if (isCNPJ && val.replace(/\D/g,'').length >= 14 && !validarCNPJ(val))
        validationError = 'CNPJ inválido'
      else if (isCPF && val.replace(/\D/g,'').length >= 11 && !validarCPF(val))
        validationError = 'CPF inválido'
      else if (isTel && val.replace(/\D/g,'').length >= 10 && !validarTelefone(val))
        validationError = 'Telefone inválido'
    }

    return (
      <div key={chave} style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <label style={lbl}>{CONFIG_LABELS[chave] ?? c.descricao ?? c.chave}</label>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {saved === chave && (
              <span style={{ fontSize: 11, color: '#065f46', background: '#ecfdf5', padding: '1px 8px', borderRadius: 20 }}>✓ Salvo</span>
            )}
            {modified && (
              <>
                <button onClick={() => cancelEdit(chave)} style={{ fontSize: 11, color: '#64748b', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>Cancelar</button>
                <button onClick={() => salvarConfig(chave)} disabled={saving === chave || !!validationError} style={{ fontSize: 11, padding: '2px 10px', background: saving === chave || validationError ? '#e2e8f0' : '#2563eb', color: saving === chave || validationError ? '#94a3b8' : '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}>
                  {saving === chave ? '...' : 'Salvar'}
                </button>
              </>
            )}
          </div>
        </div>
        {options ? (
          <select style={inp} value={val} onChange={e => onEdit(chave, e.target.value)}>
            {options.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
          </select>
        ) : (
          <input
            style={{ ...inp, borderColor: validationError ? '#fca5a5' : modified ? '#bfdbfe' : '#e2e8f0' }}
            type={type} value={val}
            onChange={e => handleChange(e.target.value)}
          />
        )}
        {validationError && (
          <p style={{ fontSize: 11, color: '#dc2626', marginTop: 3 }}>⚠ {validationError}</p>
        )}
      </div>
    )
  }

  const renderWAField = (chave: string) => {
    const c = getConfig(chave)
    if (!c) return null
    const val = getVal(chave)
    const modified = isModified(chave)
    const preview = val.replace(/\{[^}]+\}/g, (m: string) => WA_PREVIEW[m] ?? m)
    return (
      <div key={chave} style={{ background: '#fff', border: `1px solid ${modified ? '#bfdbfe' : '#e2e8f0'}`, borderRadius: 10, padding: '14px 16px', marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <p style={{ fontSize: 13, fontWeight: 500, color: '#0f172a' }}>{c.descricao ?? c.chave}</p>
          <div style={{ display: 'flex', gap: 6 }}>
            {saved === chave && <span style={{ fontSize: 11, color: '#065f46', background: '#ecfdf5', padding: '2px 8px', borderRadius: 20 }}>✓ Salvo</span>}
            {modified && (
              <>
                <button onClick={() => cancelEdit(chave)} style={{ fontSize: 11, color: '#64748b', background: 'none', border: 'none', cursor: 'pointer' }}>Cancelar</button>
                <button onClick={() => salvarConfig(chave)} disabled={saving === chave} style={{ fontSize: 11, padding: '3px 12px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}>
                  {saving === chave ? '...' : 'Salvar'}
                </button>
              </>
            )}
          </div>
        </div>
        <textarea
          value={val}
          onChange={e => onEdit(chave, e.target.value)}
          style={{ ...inp, minHeight: 90, resize: 'vertical', lineHeight: 1.7, marginBottom: 8 }}
        />
        <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 7, padding: '8px 12px' }}>
          <p style={{ fontSize: 11, color: '#0369a1', fontWeight: 500, marginBottom: 3 }}>Preview</p>
          <p style={{ fontSize: 12, color: '#374151', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{preview}</p>
        </div>
      </div>
    )
  }

  // ─── Loading / acesso ─────────────────────────────────────
  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh', fontFamily: 'var(--font-sans)', color: '#94a3b8' }}>
      Carregando configurações...
    </div>
  )
  if (!acesso) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh', fontFamily: 'var(--font-sans)', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontSize: 40 }}>🔒</div>
      <p style={{ fontSize: 15, color: '#374151' }}>Acesso restrito a admin e gerente.</p>
    </div>
  )

  // ─── Render principal ─────────────────────────────────────
  return (
    <div style={{ display: 'flex', height: '100%', fontFamily: 'var(--font-sans)', overflow: 'hidden' }}>

      {/* Sidebar interna */}
      <div style={{ width: 220, minWidth: 220, borderRight: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '18px 16px 12px', borderBottom: '1px solid #e2e8f0' }}>
          <p style={{ fontSize: 15, fontWeight: 600, color: '#0f172a' }}>Configurações</p>
        </div>
        <nav style={{ flex: 1, overflowY: 'auto', padding: '8px' }}>
          {MENU_GRUPOS.map((grupo, gi) => (
            <div key={grupo.label} style={{ marginBottom: gi < MENU_GRUPOS.length - 1 ? 4 : 0 }}>
              <div style={{ fontSize: 9.5, fontWeight: 600, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.08em', padding: '6px 10px 3px' }}>
                {grupo.label}
              </div>
              {grupo.items.map(item => (
                <button
                  key={item.key}
                  onClick={() => setActiveMenu(item.key)}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', gap: 8,
                    padding: '7px 10px', borderRadius: 7, border: 'none', cursor: 'pointer',
                    textAlign: 'left', marginBottom: 1, fontSize: 13,
                    background: activeMenu === item.key ? '#dbeafe' : 'transparent',
                    color: activeMenu === item.key ? '#1d4ed8' : '#374151',
                    fontWeight: activeMenu === item.key ? 500 : 400,
                    fontFamily: 'inherit',
                  }}
                >
                  <span style={{ fontSize: 14 }}>{item.icon}</span>
                  {item.label}
                </button>
              ))}
              {gi < MENU_GRUPOS.length - 1 && (
                <div style={{ height: 1, background: '#e2e8f0', margin: '4px 8px 4px' }} />
              )}
            </div>
          ))}
        </nav>
      </div>

      {/* Conteúdo */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '28px 36px' }}>

        {/* ── DADOS DA LOJA */}
        {activeMenu === 'loja' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>🏪 Dados da loja</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>
              Todas as informações aparecem na OS impressa, recibos e documentos.
            </p>
            <div style={card}>
              <p style={sectionTitle}>Identificação</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0 }}>
                <div style={{ gridColumn: '1/-1' }}>{renderField('loja_nome')}</div>
                {renderField('loja_nome_fantasia')}
                {renderField('loja_cnpj')}
                {renderField('loja_ie')}
                {renderField('loja_im')}
              </div>
            </div>
            <div style={card}>
              <p style={sectionTitle}>Contato</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0 }}>
                {renderField('loja_telefone')}
                {renderField('loja_whatsapp')}
                {renderField('loja_email')}
                {renderField('loja_site')}
              </div>
            </div>
            <div style={card}>
              <p style={sectionTitle}>Endereço e funcionamento</p>
              {renderField('loja_endereco')}
              {renderField('loja_horario')}
            </div>
          </div>
        )}

        {/* ── MARCA & LOGO */}
        {activeMenu === 'marca' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>🎨 Marca & Logo</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>Logo que aparece nas OS impressas, recibos e documentos.</p>
            <div style={card}>
              <input
                type="file" id="logo-file" accept="image/png,image/jpeg,image/webp"
                style={{ display: 'none' }}
                onChange={e => { const f = e.target.files?.[0]; if (f) uploadLogo(f); e.target.value = '' }}
              />
              {/* Preview area */}
              {(logoPreview || logoUrl || getVal('loja_logo_url')) ? (
                <div style={{ marginBottom: 16 }}>
                  <label style={lbl}>Logo atual</label>
                  <div style={{ background: '#0f172a', borderRadius: 8, padding: '16px 20px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                    <img
                      src={logoPreview || logoUrl || getVal('loja_logo_url')}
                      style={{ maxHeight: 60, maxWidth: 240, objectFit: 'contain', display: 'block' }}
                      alt="Logo"
                    />
                  </div>
                  <p style={{ fontSize: 11, color: '#94a3b8', marginBottom: 10 }}>Preview em fundo escuro (como aparece nas OS)</p>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      onClick={() => document.getElementById('logo-file')?.click()}
                      disabled={logoUploading}
                      style={{ fontSize: 12, padding: '6px 14px', border: '1px solid #bfdbfe', borderRadius: 7, background: '#dbeafe', color: '#2563eb', cursor: 'pointer' }}
                    >
                      {logoUploading ? 'Enviando...' : '🔄 Trocar logo'}
                    </button>
                    <button
                      onClick={deleteLogo}
                      style={{ fontSize: 12, padding: '6px 14px', border: '1px solid #fecaca', borderRadius: 7, background: '#fef2f2', color: '#dc2626', cursor: 'pointer' }}
                    >
                      🗑 Excluir
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => !logoUploading && document.getElementById('logo-file')?.click()}
                  style={{ border: '2px dashed #e2e8f0', borderRadius: 10, padding: '40px 20px', textAlign: 'center', cursor: logoUploading ? 'wait' : 'pointer', background: '#f8fafc', marginBottom: 12, transition: 'border-color 0.15s' }}
                  onMouseEnter={e => { if (!logoUploading) (e.currentTarget as HTMLElement).style.borderColor = '#93c5fd' }}
                  onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = '#e2e8f0' }}
                >
                  {logoUploading ? (
                    <p style={{ fontSize: 14, color: '#2563eb' }}>Enviando e redimensionando...</p>
                  ) : (
                    <>
                      <div style={{ fontSize: 32, marginBottom: 8 }}>🏪</div>
                      <p style={{ fontSize: 14, fontWeight: 500, color: '#374151' }}>Clique para enviar o logo</p>
                      <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>PNG, JPG, WEBP · será redimensionado para no máximo 400×100px</p>
                    </>
                  )}
                </div>
              )}
              <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 8, padding: '10px 14px', fontSize: 12, color: '#0369a1' }}>
                💡 Dimensões ideais: <strong>400×100px</strong> · formato PNG com fundo transparente. Imagens maiores são redimensionadas automaticamente.
              </div>
            </div>
          </div>
        )}

        {/* ── PARÂMETROS OPERACIONAIS */}
        {activeMenu === 'operacional' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>⚙️ Parâmetros operacionais</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>Prazos e valores usados nas regras do sistema.</p>
            <div style={card}>
              {renderField('garantia_dias', 'number')}
              {renderField('retirada_prazo_dias', 'number')}
              {renderField('retirada_taxa_mensal', 'number')}
              {renderField('os_pronta_alerta_dias', 'number')}
              {renderField('cliente_inativo_dias', 'number')}
              {renderField('compras_periodo_dias', 'text', [
                { v: '30', l: '30 dias' },
                { v: '60', l: '60 dias' },
                { v: '90', l: '90 dias' },
                { v: '180', l: '180 dias' },
                { v: '365', l: '365 dias' },
              ])}
            </div>
          </div>
        )}

        {/* ── IMPRESSÃO */}
        {activeMenu === 'impressao' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>🖨 Impressão</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>Formato padrão para cada tipo de documento.</p>
            <div style={card}>
              {renderField('recibo_os_formato', 'text', [
                { v: 'a4',   l: 'A4 — Folha comum (2 vias)' },
                { v: '80mm', l: '80mm — Bobina padrão' },
                { v: '58mm', l: '58mm — Bobina estreita' },
              ])}
              {renderField('recibo_pdv_formato', 'text', [
                { v: '80mm', l: '80mm — Bobina padrão' },
                { v: '58mm', l: '58mm — Bobina estreita' },
                { v: 'a4',   l: 'A4 — Folha comum' },
              ])}
              {renderField('recibo_garantia_formato', 'text', [
                { v: '80mm', l: '80mm — Bobina padrão' },
                { v: '58mm', l: '58mm — Bobina estreita' },
                { v: 'a4',   l: 'A4 — Folha comum' },
              ])}
            </div>
          </div>
        )}

        {/* ── NUMERAÇÃO */}
        {activeMenu === 'numeracao' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>🔢 Numeração por módulo</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>Configure o formato dos números gerados em cada módulo.</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {numeracoes.map(n => {
                const preview = [
                  n.prefixo,
                  n.usar_ano ? new Date().getFullYear() : '',
                  n.usar_mes ? String(new Date().getMonth() + 1).padStart(2, '0') : '',
                  String(n.sequencial).padStart(n.digitos, '0'),
                  n.sufixo,
                ].filter(Boolean).join('')
                return (
                  <div key={n.id} style={card}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                      <p style={{ fontSize: 14, fontWeight: 600, color: '#0f172a' }}>{MODULOS_NUM[n.modulo] ?? n.modulo}</p>
                      <code style={{ fontSize: 14, color: '#2563eb', fontWeight: 700 }}>{preview}</code>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
                      <div>
                        <label style={lbl}>Prefixo</label>
                        <input style={inp} defaultValue={n.prefixo} onBlur={e => salvarNumeracao(n, 'prefixo', e.target.value)} />
                      </div>
                      <div>
                        <label style={lbl}>Dígitos</label>
                        <input style={inp} type="number" min={1} max={10} defaultValue={n.digitos} onBlur={e => salvarNumeracao(n, 'digitos', parseInt(e.target.value))} />
                      </div>
                      <div>
                        <label style={lbl}>Reinício</label>
                        <select style={inp} defaultValue={n.reinicio} onChange={e => salvarNumeracao(n, 'reinicio', e.target.value)}>
                          <option value="nunca">Nunca</option>
                          <option value="anual">Anual</option>
                          <option value="mensal">Mensal</option>
                        </select>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 16, marginTop: 10 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12, color: '#374151' }}>
                        <input type="checkbox" defaultChecked={n.usar_ano} onChange={e => salvarNumeracao(n, 'usar_ano', e.target.checked)} />
                        Incluir ano
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12, color: '#374151' }}>
                        <input type="checkbox" defaultChecked={n.usar_mes} onChange={e => salvarNumeracao(n, 'usar_mes', e.target.checked)} />
                        Incluir mês
                      </label>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* ── MEU PLANO */}
        {activeMenu === 'plano' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>💎 Meu plano</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>Informações sobre o plano contratado.</p>
            <div style={{ ...card, border: '2px solid #bfdbfe' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18 }}>
                <div>
                  <p style={{ fontSize: 11, color: '#2563eb', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>Plano atual</p>
                  <p style={{ fontSize: 22, fontWeight: 700, color: '#0f172a' }}>Profissional</p>
                </div>
                <span style={{ fontSize: 12, fontWeight: 600, background: '#ecfdf5', color: '#065f46', padding: '4px 12px', borderRadius: 20 }}>✓ Ativo</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                {[{ l: 'Filiais', v: '1 / 1', icon: '🏪' }, { l: 'Usuários', v: '3 / 10', icon: '👤' }, { l: 'OS este mês', v: '—', icon: '🔧' }].map(m => (
                  <div key={m.l} style={{ background: '#f8fafc', borderRadius: 8, padding: '12px', textAlign: 'center' }}>
                    <div style={{ fontSize: 20, marginBottom: 6 }}>{m.icon}</div>
                    <p style={{ fontSize: 16, fontWeight: 700, color: '#0f172a' }}>{m.v}</p>
                    <p style={{ fontSize: 11, color: '#64748b' }}>{m.l}</p>
                  </div>
                ))}
              </div>
            </div>
            <div style={{ background: '#fef3c7', border: '1px solid #fde68a', borderRadius: 10, padding: '14px 18px', fontSize: 13, color: '#92400e' }}>
              Para alterar o plano ou aumentar limites, entre em contato com o suporte.
            </div>
          </div>
        )}

        {/* ── QUALIDADES DE PEÇAS */}
        {activeMenu === 'qualidades' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>🏷 Qualidades de peças</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>Defina até 10 tipos de qualidade usados no orçamento.</p>
            <div style={card}>
              {qualidades.map((q, i) => (
                <div key={q.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: i < qualidades.length - 1 ? '1px solid #f1f5f9' : 'none' }}>
                  <div style={{ width: 26, height: 26, borderRadius: '50%', background: q.cor_hex, flexShrink: 0 }} />
                  <p style={{ fontSize: 13, fontWeight: 500, color: '#0f172a', flex: 1 }}>{q.nome}</p>
                  <button onClick={() => { setQEditId(q.id); setQNome(q.nome); setQCor(q.cor_hex) }} style={{ fontSize: 12, padding: '4px 10px', border: '1px solid #e2e8f0', borderRadius: 6, background: '#fff', cursor: 'pointer', color: '#374151' }}>Editar</button>
                  <button onClick={() => toggleQualidade(q)} style={{ fontSize: 12, padding: '4px 10px', border: '1px solid #e2e8f0', borderRadius: 6, background: '#fff', cursor: 'pointer', color: q.ativo ? '#ef4444' : '#10b981' }}>
                    {q.ativo ? 'Desativar' : 'Ativar'}
                  </button>
                </div>
              ))}
            </div>
            {qualidades.length < 10 && (
              <div style={card}>
                <p style={{ fontSize: 13, fontWeight: 600, color: '#0f172a', marginBottom: 12 }}>{qEditId ? 'Editar qualidade' : '+ Nova qualidade'}</p>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
                  <div style={{ flex: 1 }}>
                    <label style={lbl}>Nome</label>
                    <input style={inp} value={qNome} onChange={e => setQNome(e.target.value)} placeholder="Ex: Semi-original" />
                  </div>
                  <div>
                    <label style={lbl}>Cor</label>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', maxWidth: 220 }}>
                      {CORES_PADRAO.map(c => (
                        <button key={c} onClick={() => setQCor(c)} style={{ width: 26, height: 26, borderRadius: '50%', background: c, border: qCor === c ? '3px solid #0f172a' : '2px solid transparent', cursor: 'pointer', flexShrink: 0 }} />
                      ))}
                    </div>
                  </div>
                  <button onClick={salvarQualidade} disabled={qSaving || !qNome.trim()} style={{ padding: '9px 16px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    {qSaving ? '...' : qEditId ? 'Salvar' : '+ Adicionar'}
                  </button>
                  {qEditId && (
                    <button onClick={() => { setQEditId(null); setQNome(''); setQCor('#2563eb') }} style={{ padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, background: '#fff', cursor: 'pointer', color: '#374151' }}>
                      Cancelar
                    </button>
                  )}
                </div>
                <p style={{ fontSize: 11, color: '#94a3b8', marginTop: 8 }}>{qualidades.length}/10 qualidades cadastradas</p>
              </div>
            )}
          </div>
        )}

        {/* ── WHATSAPP API */}
        {activeMenu === 'whatsapp' && (
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 700, color: '#0f172a', marginBottom: 24 }}>💬 WhatsApp API</h2>

            {/* Seção 1: Conexão */}
            <div style={{ marginBottom: 32 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 12 }}>Conexão</div>

              {waYCloudDisponivel && (
                <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
                  {([
                    ['meta', 'Meta direto', 'O número fica só na API'],
                    ['ycloud', 'YCloud (coexistência)', 'O número continua no aplicativo do celular'],
                  ] as const).map(([valor, titulo, descricao]) => {
                    const ativo = (waConfig?.provedor ?? 'meta') === valor
                    return (
                      <button key={valor} onClick={() => setWaConfig(c => c ? { ...c, provedor: valor } : c)}
                        style={{ flex: 1, minWidth: 200, textAlign: 'left', padding: '10px 14px', borderRadius: 8, cursor: 'pointer', border: ativo ? '2px solid #2563eb' : '1px solid #e2e8f0', background: ativo ? '#eff6ff' : '#fff' }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: ativo ? '#1d4ed8' : '#0f172a' }}>{titulo}</div>
                        <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{descricao}</div>
                      </button>
                    )
                  })}
                </div>
              )}

              {(waConfig?.provedor ?? 'meta') === 'meta' && (<>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 12 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Phone Number ID</label>
                  <input name="wa-phone-number-id" autoComplete="off" inputMode="numeric" data-lpignore="true" data-1p-ignore style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }} value={waConfig?.phone_number_id ?? ''} onChange={e => setWaConfig(c => c ? { ...c, phone_number_id: e.target.value.trim() } : c)} placeholder="1234567890123456" />
                  {waConfig?.phone_number_id && !/^\d+$/.test(waConfig.phone_number_id) && (
                    <p style={{ fontSize: 11, color: '#b91c1c', marginTop: 4 }}>O Phone Number ID tem só números. Confira se o navegador não preencheu este campo sozinho.</p>
                  )}
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Access Token</label>
                  {/* Campo de texto mascarado: com type="password" o navegador trata o par de campos como login e preenche e-mail e senha salvos */}
                  <input name="wa-access-token" type="text" autoComplete="off" spellCheck={false} data-lpignore="true" data-1p-ignore style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', ['WebkitTextSecurity' as string]: 'disc' } as React.CSSProperties} value={waConfig?.access_token ?? ''} onChange={e => setWaConfig(c => c ? { ...c, access_token: e.target.value.trim() } : c)} placeholder="EAAxxxxx..." />
                </div>
              </div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Verify Token (para o webhook)</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input style={{ flex: 1, padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'monospace', background: '#f8fafc' }} readOnly value={waConfig?.verify_token ?? ''} />
                  <button onClick={() => navigator.clipboard.writeText(waConfig?.verify_token ?? '')} style={{ padding: '10px 16px', background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12, cursor: 'pointer' }}>Copiar</button>
                </div>
              </div>
              <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 8, padding: '10px 14px', fontSize: 12, color: '#0369a1' }}>
                {/* Com www: o domínio sem www responde com redirecionamento, que a Meta não segue ao verificar o webhook */}
                URL do Webhook:{' '}<strong>https://www.octaos.com.br/api/whatsapp/webhook</strong>
                <button onClick={() => navigator.clipboard.writeText('https://www.octaos.com.br/api/whatsapp/webhook')} style={{ marginLeft: 8, padding: '2px 8px', background: '#0369a1', color: '#fff', border: 'none', borderRadius: 4, fontSize: 11, cursor: 'pointer' }}>Copiar</button>
              </div>

              {/* Diagnóstico: token, número e assinatura do app na conta do WhatsApp */}
              <div style={{ marginTop: 16, border: '1px solid #e2e8f0', borderRadius: 8, padding: '14px 16px' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>Verificar conexão</div>
                <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 10px', lineHeight: 1.5 }}>
                  Usa o token salvo acima. Para a Meta entregar as mensagens recebidas, o app precisa estar assinado na conta do WhatsApp.
                  O ID da conta aparece na Meta como &quot;Identificação da conta de mensagens&quot;, na mesma tela do Phone Number ID.
                </p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input name="wa-waba-id" autoComplete="off" inputMode="numeric" data-lpignore="true" data-1p-ignore
                    style={{ flex: 1, minWidth: 220, padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }}
                    value={waWabaId} onChange={e => setWaWabaId(e.target.value.trim())} placeholder="ID da conta do WhatsApp (só números)" />
                  <button onClick={() => diagnosticarWa(false)} disabled={waDiagLoading}
                    style={{ padding: '9px 14px', background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: waDiagLoading ? 'wait' : 'pointer', color: '#0f172a' }}>
                    {waDiagLoading ? 'Verificando...' : 'Verificar'}
                  </button>
                  <button onClick={() => diagnosticarWa(true)} disabled={waDiagLoading || !waWabaId}
                    style={{ padding: '9px 14px', background: waDiagLoading || !waWabaId ? '#93c5fd' : '#2563eb', border: 'none', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: waDiagLoading || !waWabaId ? 'not-allowed' : 'pointer', color: '#fff' }}>
                    Assinar app na conta
                  </button>
                </div>
                {waDiag && (
                  <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 8, fontSize: 12, lineHeight: 1.6, background: waDiag.ok ? '#f0fdf4' : '#fef2f2', border: `1px solid ${waDiag.ok ? '#bbf7d0' : '#fecaca'}`, color: waDiag.ok ? '#166534' : '#991b1b' }}>
                    {waDiag.linhas.map((l, i) => <div key={i}>{l}</div>)}
                  </div>
                )}
              </div>
              </>)}

              {waConfig?.provedor === 'ycloud' && (<>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 12 }}>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Número da loja (formato internacional)</label>
                    <input name="wa-ycloud-numero" autoComplete="off" data-lpignore="true" data-1p-ignore style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }} value={waConfig.ycloud_numero ?? ''} onChange={e => setWaConfig(c => c ? { ...c, ycloud_numero: e.target.value.replace(/[^\d+]/g, '') } : c)} placeholder="+554192550123" />
                    <div style={{ marginTop: 4, fontSize: 11, color: '#64748b' }}>Exatamente como aparece em YCloud → WhatsApp accounts (pode vir sem o nono dígito).</div>
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>API Key da YCloud</label>
                    {/* O valor salvo não volta para o campo: assim nem um salvamento com o campo vazio nem o preenchimento automático do navegador conseguem apagá-lo */}
                    <input name="wa-ycloud-api-key" type="text" autoComplete="off" spellCheck={false} data-lpignore="true" data-1p-ignore style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', ['WebkitTextSecurity' as string]: 'disc' } as React.CSSProperties} value={waChaveNova} onChange={e => setWaChaveNova(e.target.value.trim())} placeholder={waConfig.ycloud_api_key ? 'Cole aqui só para trocar a chave' : 'Painel YCloud → Developers → API Keys'} />
                    <EstadoCredencial salva={!!waConfig.ycloud_api_key} erroDaSalva={erroChaveYCloud(waConfig.ycloud_api_key)} nova={waChaveNova} erro={erroChaveYCloud(waChaveNova)} />
                  </div>
                </div>
                <div style={{ marginBottom: 12 }}>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Segredo do webhook (a YCloud mostra ao criar o endpoint)</label>
                  <input name="wa-ycloud-webhook-secret" type="text" autoComplete="off" spellCheck={false} data-lpignore="true" data-1p-ignore style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', ['WebkitTextSecurity' as string]: 'disc' } as React.CSSProperties} value={waSegredoNovo} onChange={e => setWaSegredoNovo(e.target.value.trim())} placeholder={waConfig.ycloud_webhook_secret ? 'Cole aqui só para trocar o segredo' : 'whsec_...'} />
                  <EstadoCredencial salva={!!waConfig.ycloud_webhook_secret} erroDaSalva={erroSegredoYCloud(waConfig.ycloud_webhook_secret)} nova={waSegredoNovo} erro={erroSegredoYCloud(waSegredoNovo)} />
                </div>
                <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 8, padding: '10px 14px', fontSize: 12, color: '#0369a1', lineHeight: 1.6 }}>
                  URL do Webhook para cadastrar na YCloud:{' '}
                  <strong style={{ wordBreak: 'break-all' }}>{`https://www.octaos.com.br/api/whatsapp/ycloud/${waConfig.verify_token}`}</strong>
                  <button onClick={() => navigator.clipboard.writeText(`https://www.octaos.com.br/api/whatsapp/ycloud/${waConfig.verify_token}`)} style={{ marginLeft: 8, padding: '2px 8px', background: '#0369a1', color: '#fff', border: 'none', borderRadius: 4, fontSize: 11, cursor: 'pointer' }}>Copiar</button>
                  <div style={{ marginTop: 6 }}>
                    Eventos a ativar: <code>whatsapp.inbound_message.received</code>, <code>whatsapp.message.updated</code> e <code>whatsapp.smb.message.echoes</code>.
                  </div>
                </div>
              </>)}
            </div>

            {/* Seção 2: Bot */}
            <div style={{ marginBottom: 32, borderTop: '1px solid #f1f5f9', paddingTop: 24 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.07em' }}>Chatbot com IA</div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: '#0f172a' }}>
                  Ativo
                  <div onClick={() => setWaConfig(c => c ? { ...c, bot_ativo: !c.bot_ativo } : c)} style={{ width: 40, height: 22, borderRadius: 11, cursor: 'pointer', background: waConfig?.bot_ativo ? '#2563eb' : '#cbd5e1', position: 'relative', transition: 'background 0.2s' }}>
                    <div style={{ position: 'absolute', top: 3, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left 0.2s', left: waConfig?.bot_ativo ? 21 : 3 }} />
                  </div>
                </label>
              </div>
              <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Prompt do sistema</label>
              <textarea rows={5} style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', resize: 'vertical' }} value={waConfig?.bot_prompt ?? ''} onChange={e => setWaConfig(c => c ? { ...c, bot_prompt: e.target.value } : c)} />
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>Modelo: Claude Haiku 5.5 · Use [HUMANO] para instruir quando transferir para atendente.</div>
              <div style={{ marginTop: 12 }}>
                <button onClick={testarAgente} disabled={waTestando} style={{ padding: '7px 14px', background: '#fff', color: '#2563eb', border: '1px solid #bfdbfe', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: waTestando ? 'wait' : 'pointer' }}>
                  {waTestando ? 'Testando…' : 'Testar agente'}
                </button>
                {waTeste && (
                  <div style={{ marginTop: 8, fontSize: 12, lineHeight: 1.5, borderRadius: 8, padding: '10px 12px', background: waTeste.ok ? '#f0fdf4' : '#fef2f2', border: `1px solid ${waTeste.ok ? '#bbf7d0' : '#fecaca'}`, color: waTeste.ok ? '#166534' : '#991b1b' }}>
                    {waTeste.ok
                      ? `✓ A IA respondeu (${waTeste.modelo}): "${waTeste.detalhe}"`
                      : `⚠ A IA não respondeu: ${waTeste.detalhe}`}
                    {waTeste.loja && (
                      <div style={{ marginTop: 8, color: '#334155' }}>
                        <strong>O que o agente sabe sobre a loja e a data:</strong>
                        <div style={{ whiteSpace: 'pre-wrap' }}>{waTeste.loja}</div>
                      </div>
                    )}
                    <div style={{ marginTop: 8, color: '#334155' }}>
                      <strong>O que o agente fez nas últimas mensagens recebidas:</strong>
                      {waTeste.falhas.length === 0 && <div>Nenhum registro ainda. Mande uma mensagem para o número da loja, espere 30 segundos e teste de novo.</div>}
                      {waTeste.falhas.map((f, i) => (
                        <div key={i} style={{ color: f.status === 'erro' ? '#991b1b' : '#334155' }}>
                          {new Date(f.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })} · final {String(f.telefone ?? '').slice(-4)} · {f.mensagem}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              {waBot ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginTop: 14 }}>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Nome do agente</label>
                    <input name="wa-bot-nome" autoComplete="off" maxLength={30} placeholder="ex.: Sol" style={{ width: 240, padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }} value={waBot.nome} onChange={e => setWaBot(c => c ? { ...c, nome: e.target.value } : c)} />
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>O agente se apresenta com este nome na primeira mensagem ("Oi! Aqui é a Sol, da SOS Celulares"), em vez de "assistente virtual". Se o cliente perguntar se é um robô, ele responde a verdade. Em branco, usa a apresentação genérica.</div>
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Pausa quando alguém da loja responde (minutos)</label>
                    <input name="wa-bot-pausa" type="number" min={1} style={{ width: 120, padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }} value={waBot.pausa_min} onChange={e => setWaBot(c => c ? { ...c, pausa_min: Math.max(1, parseInt(e.target.value, 10) || 1) } : c)} />
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>O agente responde primeiro. Quando alguém responde pelo celular ou pelo Inbox, ele fica calado naquela conversa por esse tempo.</div>
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Números de teste (opcional)</label>
                    <input name="wa-bot-numeros-teste" autoComplete="off" style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }} value={waNumerosTeste} onChange={e => setWaNumerosTeste(e.target.value)} placeholder="41 98765-4321, 41 91234-5678" />
                    <div style={{ fontSize: 11, color: waNumerosTeste.trim() ? '#b45309' : '#94a3b8', marginTop: 4 }}>
                      {waNumerosTeste.trim() ? 'Modo de teste: o agente só responde a estes números.' : 'Vazio: o agente responde a todos os clientes.'}
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>WhatsApp do responsável (consultas do agente)</label>
                    <input name="wa-bot-dono" autoComplete="off" style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }} value={waBot.dono_telefone} onChange={e => setWaBot(c => c ? { ...c, dono_telefone: e.target.value.replace(/[^\d ()+-]/g, '') } : c)} placeholder="41 98765-4321" />
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>Quando o agente não sabe responder (preço de um reparo, prazo), ele pergunta neste número e repassa a resposta ao cliente. Vazio: ele transfere para atendimento.</div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div>
                      <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Prazo da consulta (min)</label>
                      <input name="wa-bot-consulta-prazo" type="number" min={1} style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }} value={waBot.consulta_timeout_min} onChange={e => setWaBot(c => c ? { ...c, consulta_timeout_min: Math.max(1, parseInt(e.target.value, 10) || 1) } : c)} />
                    </div>
                    <div>
                      <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Validade da resposta (dias)</label>
                      <input name="wa-bot-validade" type="number" min={1} style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }} value={waBot.conhecimento_validade_dias} onChange={e => setWaBot(c => c ? { ...c, conhecimento_validade_dias: Math.max(1, parseInt(e.target.value, 10) || 1) } : c)} />
                    </div>
                    <div style={{ gridColumn: '1 / -1', fontSize: 11, color: '#94a3b8' }}>Sem resposta no prazo, o cliente é avisado e a conversa fica pendente. Cada resposta sua vale para perguntas iguais durante a validade.</div>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Mensagens automáticas do aplicativo (uma por linha)</label>
                    <textarea name="wa-bot-mensagens-automaticas" rows={2} style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', resize: 'vertical' }} value={waBot.mensagens_automaticas.join(QUEBRA)} onChange={e => setWaBot(c => c ? { ...c, mensagens_automaticas: e.target.value.split(QUEBRA) } : c)} placeholder="Cole aqui o texto da saudação e da mensagem de ausência do WhatsApp Business" />
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>Toda mensagem enviada pelo celular pausa o agente. As que estiverem aqui, com o texto idêntico, não pausam.</div>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Informações da loja para o agente</label>
                    <textarea name="wa-bot-informacoes" rows={8} maxLength={4000} placeholder={'Formas de pagamento, prazos, agendamento, o que a loja não faz…'} style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', resize: 'vertical', lineHeight: 1.5 }} value={waBot.informacoes} onChange={e => setWaBot(c => c ? { ...c, informacoes: e.target.value } : c)} />
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>O que estiver aqui o agente informa ao cliente sem consultar você: formas de pagamento, prazo dos reparos, agendamento. Escreva em frases simples, uma por linha.</div>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 6 }}>Modelo de IA do agente</label>
                    <select name="wa-bot-modelo" style={{ width: 360, maxWidth: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', background: '#fff' }} value={waBot.modelo} onChange={e => setWaBot(c => c ? { ...c, modelo: e.target.value } : c)}>
                      <option value="">Padrão do sistema (Haiku 5.5)</option>
                      {MODELOS_DO_AGENTE.map(m => <option key={m.id} value={m.id}>{m.rotulo}</option>)}
                    </select>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>Os modelos mais capazes entendem melhor conversas confusas e erram menos, e custam mais por mensagem. A troca vale a partir da próxima mensagem; use "Testar agente" para confirmar que o modelo responde.</div>
                  </div>
                  <OrcamentoAutomatico precos={waBot.precos} onChange={precos => setWaBot(c => c ? { ...c, precos } : c)} />
                  <PixDoAgente pix={waBot.pix} onChange={pix => setWaBot(c => c ? { ...c, pix } : c)} />
                </div>
              ) : (
                <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '10px 14px', fontSize: 12, color: '#92400e', marginTop: 12 }}>
                  Para usar a pausa por atendente, o modo de teste e as consultas ao responsável, rode antes o arquivo <code>supabase-whatsapp-agente-migration.sql</code> no banco.
                </div>
              )}
              {waMateriais && (
                <div style={{ marginTop: 16 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 6 }}>Materiais que o agente pode enviar ({waMateriais.length})</div>
                  {waMateriais.map(m => (
                    <div key={m.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: '#f8fafc', borderRadius: 6, padding: '8px 10px', marginBottom: 6 }}>
                      <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: '#334155', lineHeight: 1.45 }}>
                        <strong>{m.tipo === 'video' ? '🎬' : m.tipo === 'imagem' ? '🖼' : '📄'} {m.titulo}</strong>
                        <div>Enviar quando: {m.quando_enviar}</div>
                        {m.legenda && <div style={{ color: '#64748b' }}>Legenda: {m.legenda}</div>}
                      </div>
                      <button onClick={() => removerMaterial(m.id)} title="O agente deixa de enviar este material" style={{ flexShrink: 0, padding: '3px 8px', background: 'none', color: '#dc2626', border: '1px solid #fecaca', borderRadius: 4, fontSize: 11, cursor: 'pointer' }}>Remover</button>
                    </div>
                  ))}
                  <div style={{ border: '1px dashed #cbd5e1', borderRadius: 8, padding: 12, display: 'grid', gap: 8 }}>
                    <input name="wa-material-titulo" autoComplete="off" style={{ width: '100%', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 13, fontFamily: 'inherit' }} value={matTitulo} onChange={e => setMatTitulo(e.target.value)} placeholder="Título, ex.: Diferença entre as qualidades de tela" />
                    <input name="wa-material-quando" autoComplete="off" style={{ width: '100%', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 13, fontFamily: 'inherit' }} value={matQuando} onChange={e => setMatQuando(e.target.value)} placeholder="Quando enviar, ex.: quando o cliente perguntar a diferença entre tela original, OLED e Incell" />
                    <input name="wa-material-legenda" autoComplete="off" style={{ width: '100%', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 13, fontFamily: 'inherit' }} value={matLegenda} onChange={e => setMatLegenda(e.target.value)} placeholder="Legenda que vai junto (opcional)" />
                    <input ref={matArquivo} type="file" accept="video/mp4,image/jpeg,image/png,application/pdf" style={{ fontSize: 12 }} />
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <button onClick={adicionarMaterial} disabled={matEnviando} style={{ padding: '7px 14px', background: matEnviando ? '#a5b4fc' : '#2563eb', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: matEnviando ? 'not-allowed' : 'pointer' }}>{matEnviando ? 'Enviando…' : 'Adicionar material'}</button>
                      <span style={{ fontSize: 11, color: '#94a3b8' }}>Vídeo MP4 até 16 MB · imagem até 5 MB · PDF</span>
                    </div>
                    {matMsg && <div style={{ fontSize: 12, color: matMsg.startsWith('❌') ? '#dc2626' : matMsg.startsWith('✅') ? '#059669' : '#475569' }}>{matMsg}</div>}
                  </div>
                </div>
              )}
              {waMemoria && (
                <div style={{ marginTop: 16 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, color: '#475569', marginBottom: 6 }}>Respostas que o agente memorizou ({waMemoria.length})</div>
                  {waMemoria.length === 0 && <div style={{ fontSize: 12, color: '#94a3b8' }}>Nenhuma ainda. Cada resposta sua a uma consulta aparece aqui.</div>}
                  {waMemoria.map(m => {
                    const vencida = !!m.valido_ate && new Date(m.valido_ate).getTime() < Date.now()
                    return (
                      <div key={m.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: '#f8fafc', borderRadius: 6, padding: '8px 10px', marginBottom: 6, opacity: vencida ? 0.55 : 1 }}>
                        <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: '#334155', lineHeight: 1.45 }}>
                          <strong>{m.assunto}</strong>
                          <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.resposta}</div>
                          <div style={{ fontSize: 11, color: '#94a3b8' }}>
                            {new Date(m.criado_em).toLocaleDateString('pt-BR')}
                            {m.valido_ate ? ` · ${vencida ? 'venceu' : 'vale até'} ${new Date(m.valido_ate).toLocaleDateString('pt-BR')}` : ' · permanente (guardada com .memoria)'}
                          </div>
                        </div>
                        <button onClick={() => esquecerResposta(m.id)} title="O agente deixa de usar esta resposta e volta a perguntar" style={{ flexShrink: 0, padding: '3px 8px', background: 'none', color: '#dc2626', border: '1px solid #fecaca', borderRadius: 4, fontSize: 11, cursor: 'pointer' }}>Esquecer</button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Seção 3: Templates */}
            <div style={{ marginBottom: 32, borderTop: '1px solid #f1f5f9', paddingTop: 24 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 6 }}>Avisos automáticos de OS</div>
              <div style={{ fontSize: 12, color: '#64748b', marginBottom: 12, lineHeight: 1.5 }}>
                Cada aviso usa um modelo de mensagem cadastrado no provedor com o nome e o texto abaixo. Ligue o aviso só depois de a Meta aprovar o modelo; antes disso o envio é recusado.
              </div>
              {!waAvisos && (
                <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '10px 14px', fontSize: 12, color: '#92400e', marginBottom: 12 }}>
                  Para ligar os avisos, rode antes o arquivo <code>supabase-whatsapp-avisos-migration.sql</code> no banco.
                </div>
              )}
              {AVISOS.map(aviso => {
                const m = MODELOS_AVISO[aviso]
                const ligado = !!waAvisos?.[aviso]
                return (
                  <div key={aviso} style={{ background: '#f8fafc', borderRadius: 8, padding: '10px 12px', marginBottom: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: '#0f172a' }}>{m.titulo}</div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>{m.quando} · modelo <code>{m.modelo}</code></div>
                      </div>
                      <div
                        role="switch"
                        aria-checked={ligado}
                        aria-label={`Aviso: ${m.titulo}`}
                        onClick={() => setWaAvisos(c => c ? { ...c, [aviso]: !c[aviso] } : c)}
                        style={{ flexShrink: 0, width: 40, height: 22, borderRadius: 11, cursor: waAvisos ? 'pointer' : 'not-allowed', opacity: waAvisos ? 1 : 0.5, background: ligado ? '#2563eb' : '#cbd5e1', position: 'relative', transition: 'background 0.2s' }}
                      >
                        <div style={{ position: 'absolute', top: 3, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left 0.2s', left: ligado ? 21 : 3 }} />
                      </div>
                    </div>
                    <div style={{ marginTop: 8, fontSize: 12, color: '#334155', lineHeight: 1.5, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 6, padding: '8px 10px' }}>{m.texto}</div>
                    <button
                      onClick={() => { navigator.clipboard.writeText(m.texto); setWaModeloCopiado(aviso); setTimeout(() => setWaModeloCopiado(''), 2000) }}
                      style={{ marginTop: 6, padding: '2px 8px', background: 'none', color: '#2563eb', border: '1px solid #bfdbfe', borderRadius: 4, fontSize: 11, cursor: 'pointer' }}
                    >
                      {waModeloCopiado === aviso ? 'Copiado ✓' : 'Copiar texto'}
                    </button>
                    {aviso === 'lembrete' && waAvisos && (
                      <div style={{ marginTop: 8 }}>
                        <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>Dias depois de pronta em que o lembrete sai (separados por vírgula)</label>
                        <input name="wa-lembrete-dias" autoComplete="off" style={{ width: 160, padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }} value={waLembreteDias} onChange={e => setWaLembreteDias(e.target.value.replace(/[^\d, ]/g, ''))} placeholder="7, 30" />
                      </div>
                    )}
                    {aviso === 'ultimo_aviso' && waAvisos && (
                      <div style={{ marginTop: 8 }}>
                        <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>Dias depois de pronta em que o último aviso sai</label>
                        <input name="wa-ultimo-aviso-dias" type="number" min={1} style={{ width: 100, padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit' }} value={waAvisos.ultimo_aviso_dias} onChange={e => setWaAvisos(c => c ? { ...c, ultimo_aviso_dias: Math.max(1, parseInt(e.target.value, 10) || 1) } : c)} />
                        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>Só sai com o prazo de retirada impresso na OS já vencido. A taxa citada é a mesma impressa na OS.</div>
                      </div>
                    )}
                  </div>
                )
              })}
              {/* Aviso de pronta disparado pelo story da bancada (avisoDoStory.ts): usa o mesmo modelo de "Pronto para retirada" */}
              <div style={{ background: '#f8fafc', borderRadius: 8, padding: '10px 12px', marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#0f172a' }}>Pronto para retirada pelo story</div>
                    <div style={{ fontSize: 11, color: '#64748b' }}>Quando o story da OS entra na fila de Aprovações · modelo <code>{MODELOS_AVISO.pronta.modelo}</code></div>
                  </div>
                  <div
                    role="switch"
                    aria-checked={!!waAvisos?.story_pronta}
                    aria-label="Aviso: pronto para retirada pelo story"
                    onClick={() => setWaAvisos(c => c ? { ...c, story_pronta: !c.story_pronta, story_pronta_desde: c.story_pronta ? null : new Date().toISOString() } : c)}
                    style={{ flexShrink: 0, width: 40, height: 22, borderRadius: 11, cursor: waAvisos ? 'pointer' : 'not-allowed', opacity: waAvisos ? 1 : 0.5, background: waAvisos?.story_pronta ? '#2563eb' : '#cbd5e1', position: 'relative', transition: 'background 0.2s' }}
                  >
                    <div style={{ position: 'absolute', top: 3, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left 0.2s', left: waAvisos?.story_pronta ? 21 : 3 }} />
                  </div>
                </div>
                <div style={{ marginTop: 8, fontSize: 12, color: '#334155', lineHeight: 1.5 }}>
                  Em até 5 minutos depois de o story ser montado, a OS passa para “Pronta” e o cliente recebe o aviso de retirada. Vale só para stories montados depois de ligar, para OS em andamento abertas há menos de 60 dias, e sai entre 8h e 20h. Cada OS é avisada uma única vez: refazer ou republicar o story não avisa de novo. Só funciona na loja com a fila de Aprovações ligada.
                </div>
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 8 }}>Lembretes e último aviso são verificados uma vez por dia, pela manhã, e valem para as OS que ficarem prontas a partir de agora.</div>
            </div>

            {waMsg && <div style={{ marginBottom: 12, fontSize: 13, color: waMsg.startsWith('✅') ? '#059669' : '#dc2626' }}>{waMsg}</div>}
            <button onClick={salvarWaConfig} disabled={waSaving} style={{ padding: '11px 24px', background: waSaving ? '#a5b4fc' : '#2563eb', color: '#fff', border: 'none', borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: waSaving ? 'not-allowed' : 'pointer' }}>
              {waSaving ? 'Salvando...' : '💾 Salvar configurações WhatsApp'}
            </button>
          </div>
        )}

        {/* ── PDV */}
        {activeMenu === 'pdv_cfg' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>💳 PDV</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>Configurações do ponto de venda e caixa.</p>
            <div style={card}>
              {renderField('pdv_modo_visualizacao', 'text', [
                { v: 'padrao', l: 'Padrão' },
                { v: 'touch',  l: 'Touch (tablet)' },
                { v: 'visual', l: 'Visual (grade grande)' },
              ])}
              {renderField('pdv_permite_desconto', 'text', [
                { v: 'true',  l: 'Sim' },
                { v: 'false', l: 'Não' },
              ])}
              {renderField('pdv_desconto_maximo', 'number')}
              {renderField('pdv_exige_cliente', 'text', [
                { v: 'true',  l: 'Sim' },
                { v: 'false', l: 'Não' },
              ])}
              {renderField('caixa_max_por_filial', 'number')}
              {renderField('caixa_quem_pode_abrir', 'text', [
                { v: 'todos',   l: 'Todos os usuários' },
                { v: 'gerente', l: 'Gerente e Admin' },
                { v: 'admin',   l: 'Somente Admin' },
              ])}
            </div>
          </div>
        )}

        {/* ── ROTINAS */}
        {activeMenu === 'rotinas_cfg' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>✅ Rotinas</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>Configurações do módulo de rotinas diárias.</p>
            <div style={card}>
              {renderField('rotinas_wa_ativo', 'text', [
                { v: 'true',  l: 'Ativo — exibe sublista WhatsApp nas rotinas' },
                { v: 'false', l: 'Inativo' },
              ])}
              {renderField('rotinas_wa_aniversario', 'text', [{ v: 'true', l: 'Sim' }, { v: 'false', l: 'Não' }])}
              {renderField('rotinas_wa_os_pronta', 'text', [{ v: 'true', l: 'Sim' }, { v: 'false', l: 'Não' }])}
              {renderField('rotinas_wa_90dias', 'text', [{ v: 'true', l: 'Sim' }, { v: 'false', l: 'Não' }])}
              {renderField('rotinas_wa_inativos', 'text', [{ v: 'true', l: 'Sim' }, { v: 'false', l: 'Não' }])}
            </div>
          </div>
        )}

        {/* ── PIX */}
        {activeMenu === 'nfe' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>🧾 Nota Fiscal (NFC-e)</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>Emissão automática de NFC-e nas vendas e OS via Focus NFe. A partir de 01/01/2027 o MEI deve emitir nota em todas as vendas.</p>

            <div style={card}>
              <h3 style={{ margin: '0 0 16px', fontSize: 15, fontWeight: 600, color: '#0f172a' }}>🔒 Conexão Focus NFe</h3>
              <div style={{ marginBottom: 14 }}>
                <label style={lbl}>Token da API (da empresa cadastrada na Focus)</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type={nfeShowToken ? 'text' : 'password'}
                    style={{ flex: 1, padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'monospace' }}
                    value={nfeConfig.token}
                    onChange={e => setNfeConfig(c => ({ ...c, token: e.target.value }))}
                    placeholder="Token gerado no painel da Focus NFe"
                  />
                  <button onClick={() => setNfeShowToken(v => !v)} style={{ padding: '10px 14px', background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: 8, cursor: 'pointer', fontSize: 13 }}>
                    {nfeShowToken ? '🙈' : '👁'}
                  </button>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 14 }}>
                <div>
                  <label style={lbl}>Ambiente</label>
                  <select style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }} value={nfeConfig.ambiente} onChange={e => setNfeConfig(c => ({ ...c, ambiente: e.target.value }))}>
                    <option value="homologacao">Homologação (teste — nota sem validade)</option>
                    <option value="producao">Produção (nota valendo de verdade)</option>
                  </select>
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 20, paddingBottom: 4 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: '#374151' }}>
                    <div onClick={() => setNfeConfig(c => ({ ...c, ativo: !c.ativo }))} style={{ width: 40, height: 22, borderRadius: 11, cursor: 'pointer', background: nfeConfig.ativo ? '#2563eb' : '#cbd5e1', position: 'relative', transition: 'background 0.2s' }}>
                      <div style={{ position: 'absolute', top: 3, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left 0.2s', left: nfeConfig.ativo ? 21 : 3 }} />
                    </div>
                    Emissão ativa
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: '#374151' }}>
                    <div onClick={() => setNfeConfig(c => ({ ...c, emitir_automatico: !c.emitir_automatico }))} style={{ width: 40, height: 22, borderRadius: 11, cursor: 'pointer', background: nfeConfig.emitir_automatico ? '#2563eb' : '#cbd5e1', position: 'relative', transition: 'background 0.2s' }}>
                      <div style={{ position: 'absolute', top: 3, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left 0.2s', left: nfeConfig.emitir_automatico ? 21 : 3 }} />
                    </div>
                    Emitir automático ao finalizar venda
                  </label>
                </div>
              </div>
            </div>

            <div style={{ ...card, marginTop: 16 }}>
              <h3 style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 600, color: '#0f172a' }}>⚙️ Padrões fiscais</h3>
              <p style={{ fontSize: 12, color: '#94a3b8', marginBottom: 16 }}>Usados quando o produto não tem o campo preenchido no cadastro completo. Valide com seu contador.</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12, marginBottom: 14 }}>
                <div>
                  <label style={lbl}>CSOSN padrão</label>
                  <input style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }} value={nfeConfig.csosn_padrao} onChange={e => setNfeConfig(c => ({ ...c, csosn_padrao: e.target.value }))} placeholder="102" />
                </div>
                <div>
                  <label style={lbl}>CFOP padrão</label>
                  <input style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }} value={nfeConfig.cfop_padrao} onChange={e => setNfeConfig(c => ({ ...c, cfop_padrao: e.target.value }))} placeholder="5102" />
                </div>
                <div>
                  <label style={lbl}>Origem padrão</label>
                  <input style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }} value={nfeConfig.origem_padrao} onChange={e => setNfeConfig(c => ({ ...c, origem_padrao: e.target.value }))} placeholder="0" />
                </div>
                <div>
                  <label style={lbl}>NCM padrão (8 dígitos)</label>
                  <input style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }} value={nfeConfig.ncm_padrao} onChange={e => setNfeConfig(c => ({ ...c, ncm_padrao: e.target.value }))} placeholder="ex: 85177900" />
                </div>
              </div>
              <div>
                <label style={lbl}>Natureza da operação</label>
                <input style={{ width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }} value={nfeConfig.natureza_operacao} onChange={e => setNfeConfig(c => ({ ...c, natureza_operacao: e.target.value }))} />
              </div>
            </div>

            <div style={{ ...card, marginTop: 16, background: '#f0f9ff', border: '1px solid #bae6fd' }}>
              <h3 style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 600, color: '#0369a1' }}>📋 Checklist para ativar (uma vez só)</h3>
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#0369a1', lineHeight: 2 }}>
                <li>Certificado digital <strong>A1</strong> do CNPJ (~R$ 150/ano, compra online com validação por vídeo)</li>
                <li>Conta na <strong>Focus NFe</strong> (focusnfe.com.br — plano Retail, 30 dias grátis): cadastre a empresa, envie o certificado e gere o token</li>
                <li>Credenciamento para <strong>NFC-e na SEFAZ-PR</strong> + código CSC (o suporte da Focus orienta; seu contador faz em minutos)</li>
                <li>CNAE de <strong>comércio</strong> no MEI (Portal do Empreendedor, grátis)</li>
                <li>Teste em <strong>Homologação</strong> primeiro; quando a nota autorizar, mude para Produção</li>
              </ol>
            </div>

            {nfeMsg && <div style={{ margin: '12px 0', fontSize: 13, color: nfeMsg.startsWith('✅') ? '#059669' : '#dc2626' }}>{nfeMsg}</div>}
            <button onClick={salvarNfeConfig} disabled={nfeSaving} style={{ marginTop: 12, padding: '11px 24px', background: nfeSaving ? '#a5b4fc' : '#2563eb', color: '#fff', border: 'none', borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: nfeSaving ? 'not-allowed' : 'pointer' }}>
              {nfeSaving ? 'Salvando...' : '💾 Salvar configurações de NF'}
            </button>
          </div>
        )}

        {activeMenu === 'pix' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>📱 PIX — Mercado Pago</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>Configure a integração com o Mercado Pago para receber pagamentos PIX diretamente no sistema.</p>

            {/* Seção 1 — Credenciais */}
            <div style={card}>
              <h3 style={{ margin: '0 0 16px', fontSize: 15, fontWeight: 600, color: '#0f172a' }}>🔒 Credenciais Mercado Pago</h3>

              <div style={{ marginBottom: 14 }}>
                <label style={lbl}>Access Token de Produção</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type={pixShowToken ? 'text' : 'password'}
                    style={{ flex: 1, padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'monospace' }}
                    value={pixConfig.mp_access_token}
                    onChange={e => setPixConfig(c => ({ ...c, mp_access_token: e.target.value }))}
                    placeholder="APP_USR-..."
                  />
                  <button onClick={() => setPixShowToken(v => !v)} style={{ padding: '10px 14px', background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: 8, cursor: 'pointer', fontSize: 13 }}>
                    {pixShowToken ? '🙈' : '👁'}
                  </button>
                </div>
              </div>

              <div style={{ marginBottom: 14 }}>
                <label style={lbl}>Webhook Secret</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type={pixShowSecret ? 'text' : 'password'}
                    style={{ flex: 1, padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'monospace' }}
                    value={pixConfig.mp_webhook_secret}
                    onChange={e => setPixConfig(c => ({ ...c, mp_webhook_secret: e.target.value }))}
                    placeholder="Cole o secret do webhook aqui"
                  />
                  <button onClick={() => setPixShowSecret(v => !v)} style={{ padding: '10px 14px', background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: 8, cursor: 'pointer', fontSize: 13 }}>
                    {pixShowSecret ? '🙈' : '👁'}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
                <div onClick={() => setPixConfig(c => ({ ...c, ativo: !c.ativo }))} style={{ width: 40, height: 22, borderRadius: 11, cursor: 'pointer', background: pixConfig.ativo ? '#2563eb' : '#cbd5e1', position: 'relative', transition: 'background 0.2s' }}>
                  <div style={{ position: 'absolute', top: 3, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left 0.2s', left: pixConfig.ativo ? 21 : 3 }} />
                </div>
                <span style={{ fontSize: 13, color: '#374151' }}>PIX {pixConfig.ativo ? 'ativo' : 'inativo'} para esta filial</span>
              </div>

              {pixMsg && <div style={{ marginBottom: 12, fontSize: 13, color: pixMsg.startsWith('✅') ? '#059669' : '#dc2626' }}>{pixMsg}</div>}
              <button onClick={salvarPixConfig} disabled={pixSaving} style={{ padding: '10px 20px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 8, fontWeight: 600, fontSize: 14, cursor: pixSaving ? 'not-allowed' : 'pointer', opacity: pixSaving ? 0.7 : 1 }}>
                {pixSaving ? 'Salvando...' : 'Salvar configurações'}
              </button>
            </div>

            {/* Seção 2 — Webhook URL */}
            <div style={{ ...card, marginTop: 16 }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 600, color: '#0f172a' }}>🔗 URL do Webhook</h3>
              <p style={{ fontSize: 13, color: '#64748b', marginBottom: 12 }}>Cadastre esta URL no painel do Mercado Pago para receber confirmações de pagamento:</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  readOnly
                  style={{ flex: 1, padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, fontFamily: 'monospace', background: '#f8fafc', color: '#374151' }}
                  value={`${typeof window !== 'undefined' ? window.location.origin : process.env.NEXT_PUBLIC_APP_URL ?? ''}/api/pix/webhook`}
                />
                <button onClick={() => navigator.clipboard.writeText(`${typeof window !== 'undefined' ? window.location.origin : ''}/api/pix/webhook`)} style={{ padding: '10px 14px', background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: 8, cursor: 'pointer', fontSize: 13 }}>
                  Copiar
                </button>
              </div>
              <div style={{ marginTop: 10, display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '4px 10px', borderRadius: 20, background: pixConfig.mp_access_token ? '#dcfce7' : '#f1f5f9', color: pixConfig.mp_access_token ? '#16a34a' : '#94a3b8' }}>
                {pixConfig.mp_access_token ? '✓ Credenciais configuradas' : '○ Sem credenciais'}
              </div>
            </div>

            {/* Seção 3 — Manual (accordion) */}
            <div style={{ ...card, marginTop: 16 }}>
              <button onClick={() => setPixManualOpen(v => !v)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: '#0f172a' }}>📖 Como configurar em 4 passos</h3>
                <span style={{ fontSize: 18, color: '#64748b' }}>{pixManualOpen ? '▲' : '▼'}</span>
              </button>
              {pixManualOpen && (
                <div style={{ marginTop: 16, background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, padding: 16, fontSize: 13, color: '#1e40af', lineHeight: 2 }}>
                  <strong>1.</strong> Acesse <strong>mercadopago.com.br/developers</strong> → Suas integrações → Criar aplicação<br />
                  <strong>2.</strong> Ative o modo <strong>Produção</strong> e copie o <strong>Access Token de produção</strong> (começa com APP_USR-)<br />
                  <strong>3.</strong> Em Webhooks, cadastre a URL acima e selecione o evento <strong>&quot;payment&quot;</strong><br />
                  <strong>4.</strong> Copie o <strong>Webhook Secret</strong> gerado e cole no campo acima, depois salve
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── ASSINATURA DIGITAL */}
        {activeMenu === 'assinatura' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>✍️ Assinatura digital</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>
              Sua assinatura aparece automaticamente nos termos de compra, venda, OS e contratos.
            </p>
            {assAtual && (
              <div style={{ ...card, marginBottom: 14 }}>
                <label style={lbl}>Assinatura atual</label>
                <div style={{ background: '#fafafa', padding: 8, borderRadius: 8, border: '1px solid #f1f5f9', display: 'inline-block' }}>
                  <img src={assAtual} style={{ maxHeight: 70, display: 'block' }} alt="Assinatura" />
                </div>
              </div>
            )}
            <div style={card}>
              <label style={{ ...lbl, marginBottom: 10 }}>{assAtual ? 'Atualizar assinatura' : 'Desenhe sua assinatura'}</label>
              <div style={{ position: 'relative', border: '1.5px solid #e2e8f0', borderRadius: 10, background: '#fafafa', display: 'inline-block' }}>
                <canvas
                  ref={canvasRef} width={520} height={140}
                  style={{ display: 'block', cursor: 'crosshair', borderRadius: 10 }}
                  onMouseDown={assDown} onMouseMove={assMove} onMouseUp={assUp} onMouseLeave={assUp}
                />
                {!assNova && (
                  <p style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', color: '#cbd5e1', fontSize: 14, pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' }}>
                    Assine aqui com o mouse...
                  </p>
                )}
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 12, alignItems: 'center' }}>
                {assNova && <button onClick={assLimpar} style={{ fontSize: 12, color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>Limpar</button>}
                {assSaved && <span style={{ fontSize: 12, color: '#065f46', background: '#ecfdf5', padding: '4px 12px', borderRadius: 20 }}>✓ Salvo!</span>}
                <button onClick={assSalvar} disabled={assSaving || !assNova} style={{ marginLeft: 'auto', padding: '9px 22px', background: assSaving || !assNova ? '#e2e8f0' : '#2563eb', color: assSaving || !assNova ? '#94a3b8' : '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: assSaving || !assNova ? 'not-allowed' : 'pointer' }}>
                  {assSaving ? 'Salvando...' : 'Salvar assinatura'}
                </button>
              </div>
            </div>
            <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 10, padding: '12px 16px', fontSize: 13, color: '#1d4ed8' }}>
              💡 Vinculada ao seu usuário. Aparece em todos os documentos como <strong>assinatura do responsável</strong>.
            </div>
          </div>
        )}

        {/* ── ALERTAS */}
        {activeMenu === 'alertas' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>🔔 Estratégia de alertas</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>
              Dias em que o sistema alerta em cada situação. Refletem nas rotinas, CRM e fechamento.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={card}>
                <p style={sectionTitle}>⏰ OS pronta não retirada</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
                  {renderField('alerta_os_pronta_1', 'number')}
                  {renderField('alerta_os_pronta_2', 'number')}
                  {renderField('alerta_os_pronta_3', 'number')}
                  {renderField('alerta_os_pronta_4', 'number')}
                </div>
              </div>
              <div style={card}>
                <p style={sectionTitle}>📦 Aparelho retido além do prazo</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                  {renderField('alerta_aparelho_1', 'number')}
                  {renderField('alerta_aparelho_2', 'number')}
                  {renderField('alerta_aparelho_3', 'number')}
                </div>
              </div>
              <div style={card}>
                <p style={sectionTitle}>😴 Cliente inativo</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                  {renderField('alerta_cliente_inativo_1', 'number')}
                  {renderField('alerta_cliente_inativo_2', 'number')}
                  {renderField('alerta_cliente_inativo_3', 'number')}
                </div>
              </div>
              <div style={card}>
                <p style={sectionTitle}>🏭 Resposta do fornecedor (garantia)</p>
                {renderField('alerta_garantia_resposta', 'number')}
              </div>
              <div style={{ background: '#dbeafe', border: '1px solid #bfdbfe', borderRadius: 10, padding: '12px 16px', fontSize: 13, color: '#1d4ed8' }}>
                💡 Estes valores alimentam automaticamente as rotinas, o CRM, o fechamento e os alertas de WhatsApp.
              </div>
            </div>
          </div>
        )}

        {/* ── USUÁRIOS */}
        {activeMenu === 'usuarios' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>👥 Usuários</h2>
                <p style={{ fontSize: 13, color: '#64748b' }}>Gerencie os usuários e seus cargos.</p>
              </div>
              <button onClick={() => abrirUModal()} style={{ padding: '9px 18px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>
                + Novo usuário
              </button>
            </div>

            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                    {['Nome', 'Cargo', 'Status', 'Desde', ''].map(h => (
                      <th key={h} style={{ padding: '9px 16px', textAlign: 'left', fontSize: 11, fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {usuarios.length === 0 ? (
                    <tr><td colSpan={5} style={{ padding: '40px', textAlign: 'center', color: '#94a3b8' }}>Nenhum usuário encontrado.</td></tr>
                  ) : usuarios.map(u => (
                    <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '11px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ width: 30, height: 30, borderRadius: '50%', background: '#dbeafe', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
                            {u.nome.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <p style={{ fontWeight: 500, color: '#0f172a' }}>{u.nome}</p>
                            {u.email && <p style={{ fontSize: 11, color: '#94a3b8' }}>{u.email}</p>}
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '11px 16px' }}>
                        <span style={{ fontSize: 12, padding: '2px 10px', borderRadius: 20, background: '#f1f5f9', color: '#374151', fontWeight: 500 }}>{CARGO_LABEL_CFG[u.papel] ?? u.papel}</span>
                        {CARGOS_LOCKED.includes(u.papel as Cargo) && <span style={{ fontSize: 10, marginLeft: 6, color: '#94a3b8' }}>🔒</span>}
                      </td>
                      <td style={{ padding: '11px 16px' }}>
                        <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, fontWeight: 600, background: u.ativo ? '#ecfdf5' : '#f1f5f9', color: u.ativo ? '#065f46' : '#94a3b8' }}>
                          {u.ativo ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td style={{ padding: '11px 16px', fontSize: 12, color: '#94a3b8' }}>
                        {new Date(u.created_at).toLocaleDateString('pt-BR')}
                      </td>
                      <td style={{ padding: '11px 16px' }}>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button onClick={() => abrirUModal(u)} style={{ fontSize: 12, padding: '4px 12px', border: '1px solid #e2e8f0', borderRadius: 6, background: '#fff', cursor: 'pointer', color: '#374151' }}>
                            Editar
                          </button>
                          {!CARGOS_LOCKED.includes(u.papel as Cargo) && (
                            <button onClick={() => toggleUsuarioAtivo(u)} style={{ fontSize: 12, padding: '4px 12px', border: '1px solid #e2e8f0', borderRadius: 6, background: '#fff', cursor: 'pointer', color: u.ativo ? '#ef4444' : '#10b981' }}>
                              {u.ativo ? 'Desativar' : 'Ativar'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Modal usuário */}
            {uModal && (
              <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setUModal(false)}>
                <div style={{ background: '#fff', borderRadius: 14, padding: 28, width: 420, boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
                  <h3 style={{ fontSize: 16, fontWeight: 600, color: '#0f172a', marginBottom: 20 }}>{uEditId ? 'Editar usuário' : 'Novo usuário'}</h3>
                  <div style={{ marginBottom: 14 }}>
                    <label style={lbl}>Nome completo</label>
                    <input style={inp} value={uNome} onChange={e => setUNome(e.target.value)} placeholder="Nome do usuário" />
                  </div>
                  {!uEditId && (
                    <div style={{ marginBottom: 14 }}>
                      <label style={lbl}>E-mail</label>
                      <input style={inp} type="email" value={uEmail} onChange={e => setUEmail(e.target.value)} placeholder="email@exemplo.com" />
                      <p style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>O usuário precisa ativar a conta via e-mail. Para definir a senha, use o painel Supabase.</p>
                    </div>
                  )}
                  <div style={{ marginBottom: 14 }}>
                    <label style={lbl}>Cargo</label>
                    <select style={inp} value={uPapel} onChange={e => setUPapel(e.target.value as Cargo)}>
                      {CARGOS.map(c => <option key={c} value={c}>{CARGO_LABEL_CFG[c] ?? c}</option>)}
                    </select>
                  </div>
                  {uEditId && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, marginBottom: 20 }}>
                      <input type="checkbox" checked={uAtivo} onChange={e => setUAtivo(e.target.checked)} />
                      Usuário ativo
                    </label>
                  )}
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
                    <button onClick={() => setUModal(false)} style={{ padding: '8px 18px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, background: '#fff', cursor: 'pointer', color: '#374151' }}>Cancelar</button>
                    <button onClick={salvarUsuario} disabled={uSaving || !uNome.trim()} style={{ padding: '8px 18px', background: uSaving || !uNome.trim() ? '#e2e8f0' : '#2563eb', color: uSaving || !uNome.trim() ? '#94a3b8' : '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>
                      {uSaving ? 'Salvando...' : 'Salvar'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── PERMISSÕES */}
        {activeMenu === 'permissoes' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>🔐 Permissões por cargo</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 6 }}>Defina quais módulos cada cargo pode acessar. Alterações têm efeito imediato.</p>
            <div style={{ background: '#fef3c7', border: '1px solid #fde68a', borderRadius: 8, padding: '10px 16px', marginBottom: 20, fontSize: 13, color: '#92400e' }}>
              🔒 <strong>Administrador</strong> e <strong>Gerente</strong> têm acesso total e não podem ter permissões removidas.
            </div>

            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0' }}>
                    <th style={{ padding: '10px 16px', textAlign: 'left', fontSize: 11, fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap', minWidth: 160 }}>Módulo</th>
                    {CARGOS.map(c => (
                      <th key={c} style={{ padding: '10px 12px', textAlign: 'center', fontSize: 11, fontWeight: 600, color: CARGOS_LOCKED.includes(c) ? '#2563eb' : '#64748b', letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
                        {CARGO_LABEL_CFG[c] ?? c} {CARGOS_LOCKED.includes(c) ? '🔒' : ''}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {MODULOS_PERM.map((m, mi) => (
                    <tr key={m.key} style={{ borderBottom: '1px solid #f1f5f9', background: mi % 2 === 0 ? '#fff' : '#fafafa' }}>
                      <td style={{ padding: '10px 16px', fontWeight: 500, color: '#374151' }}>
                        {m.icon} {m.label}
                      </td>
                      {CARGOS.map(c => {
                        const permitido = getPermitido(c, m.key)
                        const locked = CARGOS_LOCKED.includes(c)
                        return (
                          <td key={c} style={{ padding: '10px 12px', textAlign: 'center' }}>
                            <button
                              onClick={() => !locked && togglePermissao(c, m.key)}
                              disabled={permSaving || locked}
                              style={{
                                width: 32, height: 20, borderRadius: 10, border: 'none', cursor: locked ? 'default' : 'pointer',
                                background: permitido ? '#2563eb' : '#e2e8f0',
                                position: 'relative', transition: 'background 0.2s',
                                opacity: locked ? 0.7 : 1,
                              }}
                              title={locked ? 'Não pode ser alterado' : permitido ? 'Clique para revogar' : 'Clique para permitir'}
                            >
                              <span style={{
                                position: 'absolute', top: 2, width: 16, height: 16, borderRadius: '50%', background: '#fff',
                                transition: 'left 0.2s', left: permitido ? 14 : 2,
                                boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                              }} />
                            </button>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── HISTÓRICO */}
        {activeMenu === 'formas_pgto' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>💳 Formas de pagamento</h2>
                <p style={{ fontSize: 13, color: '#64748b' }}>Configure taxas, parcelamento e disponibilidade de cada forma.</p>
              </div>
              <button onClick={salvarFormasPgto} disabled={formasSaving} style={{ padding: '9px 20px', background: formasSaved ? '#10b981' : formasSaving ? '#93c5fd' : '#2563eb', color: '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>
                {formasSaved ? '✓ Salvo' : formasSaving ? 'Salvando...' : 'Salvar alterações'}
              </button>
            </div>

            {/* Aviso de repasse */}
            <div style={{ background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 10, padding: '10px 16px', marginBottom: 16, fontSize: 13, color: '#92400e', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <span style={{ fontSize: 16 }}>⚠️</span>
              <span><strong>As taxas são repassadas ao cliente.</strong> Ao selecionar a forma de pagamento no PDV ou OS, o sistema soma a taxa ao valor e exibe o total atualizado antes de finalizar.</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {formasPgto.map(f => (
                <div key={f.key} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', opacity: f.ativo ? 1 : 0.55 }}>
                  {/* Linha principal */}
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr 1fr', alignItems: 'center', padding: '12px 16px', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 20 }}>{f.icone}</span>
                      <span style={{ fontWeight: 600, color: '#0f172a', fontSize: 14 }}>{f.label}</span>
                    </div>
                    {/* Taxa fixa R$ */}
                    <div>
                      <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Taxa fixa</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ fontSize: 12, color: '#64748b' }}>R$</span>
                        <input type="number" min="0" step="0.01" value={f.taxa_fixa} onChange={e => updateForma(f.key, 'taxa_fixa', parseFloat(e.target.value) || 0)}
                          style={{ width: 72, padding: '5px 8px', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 13, outline: 'none' }} />
                      </div>
                    </div>
                    {/* Parcelável */}
                    <div>
                      <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Parcelável</div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                        <input type="checkbox" checked={f.parcelavel} onChange={e => updateForma(f.key, 'parcelavel', e.target.checked)} />
                        <span style={{ fontSize: 12, color: '#64748b' }}>{f.parcelavel ? 'Sim' : 'Não'}</span>
                      </label>
                    </div>
                    {/* Máx. parcelas */}
                    <div>
                      <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Máx.</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <input type="number" min="2" max="24" value={f.max_parcelas} disabled={!f.parcelavel}
                          onChange={e => updateForma(f.key, 'max_parcelas', parseInt(e.target.value) || 2)}
                          style={{ width: 56, padding: '5px 8px', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 13, outline: 'none', opacity: f.parcelavel ? 1 : 0.35 }} />
                        <span style={{ fontSize: 12, color: '#64748b' }}>x</span>
                      </div>
                    </div>
                    {/* Ativo */}
                    <div>
                      <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Status</div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                        <input type="checkbox" checked={f.ativo} onChange={e => updateForma(f.key, 'ativo', e.target.checked)} />
                        <span style={{ fontSize: 12, fontWeight: 500, color: f.ativo ? '#065f46' : '#94a3b8' }}>{f.ativo ? 'Ativo' : 'Inativo'}</span>
                      </label>
                    </div>
                    {/* Indicador taxa à vista (apenas para não-parcelável) */}
                    <div>
                      {!f.parcelavel && (
                        <>
                          <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Taxa %</div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <input type="number" min="0" max="30" step="0.01" value={f.taxa_pct}
                              onChange={e => updateForma(f.key, 'taxa_pct', parseFloat(e.target.value) || 0)}
                              style={{ width: 72, padding: '5px 8px', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 13, outline: 'none' }} />
                            <span style={{ fontSize: 12, color: '#64748b' }}>%</span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Sub-tabela por parcela — apenas para formas parceláveis */}
                  {f.parcelavel && f.max_parcelas >= 2 && (
                    <div style={{ borderTop: '1px solid #f1f5f9', background: '#f8fafc', padding: '12px 16px' }}>
                      <p style={{ fontSize: 11, color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 10 }}>
                        Taxa por número de parcelas (repassada ao cliente)
                      </p>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {Array.from({ length: f.max_parcelas - 1 }, (_, i) => i + 2).map(n => {
                          const tp = ensureTaxasParcelas(f)
                          const taxa = tp[String(n)] ?? 0
                          return (
                            <div key={n} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', minWidth: 72 }}>
                              <span style={{ fontSize: 11, fontWeight: 700, color: '#374151', marginBottom: 4 }}>{n}x</span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                                <input type="number" min="0" max="50" step="0.1" value={taxa}
                                  onChange={e => updateTaxaParcela(f.key, n, parseFloat(e.target.value) || 0)}
                                  style={{ width: 52, padding: '4px 6px', border: '1px solid #e2e8f0', borderRadius: 5, fontSize: 12, outline: 'none', textAlign: 'center' }} />
                                <span style={{ fontSize: 11, color: '#94a3b8' }}>%</span>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                      {f.taxa_fixa > 0 && (
                        <p style={{ fontSize: 11, color: '#92400e', marginTop: 8 }}>
                          + R$ {f.taxa_fixa.toFixed(2).replace('.', ',')} fixo é somado em todas as parcelas acima.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 10, padding: '12px 16px', marginTop: 16, fontSize: 12, color: '#0369a1' }}>
              💡 <strong>Como funciona o cálculo:</strong> Total com taxa = valor base × (1 + taxa%/100) + taxa fixa R$.
              A taxa efetiva exibida ao operador reflete o percentual real de acréscimo sobre o valor original.
            </div>
          </div>
        )}

        {activeMenu === 'historico' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>📜 Histórico de alterações</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>Todas as mudanças com possibilidade de reverter.</p>
            {historico.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 60, color: '#94a3b8' }}>
                <div style={{ fontSize: 36, marginBottom: 12 }}>📜</div>
                <p>Nenhuma alteração registrada.</p>
              </div>
            ) : (
              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                      {['Configuração','Anterior','Novo','Versão','Usuário','Quando',''].map(h => (
                        <th key={h} style={{ padding: '9px 14px', textAlign: 'left', fontSize: 11, fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {historico.map(h => (
                      <tr key={h.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '9px 14px' }}><code style={{ fontSize: 11, color: '#2563eb' }}>{h.chave}</code></td>
                        <td style={{ padding: '9px 14px', color: '#94a3b8', fontSize: 12, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.valor_anterior?.slice(0, 30) ?? '—'}</td>
                        <td style={{ padding: '9px 14px', color: '#374151', fontSize: 12, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.valor_novo.slice(0, 30)}</td>
                        <td style={{ padding: '9px 14px' }}><span style={{ fontSize: 10, background: '#dbeafe', color: '#2563eb', padding: '1px 6px', borderRadius: 20 }}>v{h.versao}</span></td>
                        <td style={{ padding: '9px 14px', fontSize: 12, color: '#64748b' }}>{(h.perfis as any)?.nome ?? '—'}</td>
                        <td style={{ padding: '9px 14px', fontSize: 11, color: '#94a3b8' }}>
                          {new Date(h.alterado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td style={{ padding: '9px 14px' }}>
                          {h.valor_anterior && (
                            <button
                              onClick={async (e) => {
                                const btn = e.currentTarget
                                btn.disabled = true; btn.textContent = '...'
                                await reverterConfig(h)
                                btn.disabled = false; btn.textContent = '↩ Reverter'
                              }}
                              style={{ fontSize: 11, padding: '3px 10px', border: '1px solid #fde68a', borderRadius: 6, background: '#fef3c7', cursor: 'pointer', color: '#92400e' }}
                            >
                              ↩ Reverter
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeMenu === 'campos_personalizados' && (
          <div>
            <p style={{ fontSize: 14, fontWeight: 600, color: '#0f172a', marginBottom: 16 }}>Campos personalizados</p>
            <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
              {(['produto','venda','os','cliente'] as const).map(e => (
                <button key={e} onClick={() => setCamposEntidade(e)}
                  style={{ padding: '6px 14px', borderRadius: 20, border: '1px solid #e2e8f0', fontSize: 12, fontWeight: 600, cursor: 'pointer', background: camposEntidade === e ? '#2563eb' : '#fff', color: camposEntidade === e ? '#fff' : '#64748b' }}>
                  {{ produto: 'Produtos', venda: 'Vendas', os: 'OS', cliente: 'Clientes' }[e]}
                </button>
              ))}
            </div>
            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden', marginBottom: 12 }}>
              {listaCampos.length === 0 ? (
                <p style={{ padding: 20, textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>Nenhum campo criado para este módulo.</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                      {['Nome','Tipo','Opções','Obrigatório','Ordem','Ações'].map(h => (
                        <th key={h} style={{ padding: '8px 14px', textAlign: 'left', fontSize: 11, fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {listaCampos.map(c => (
                      <tr key={c.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '9px 14px', fontWeight: 500, color: '#1e293b' }}>{c.nome}</td>
                        <td style={{ padding: '9px 14px', color: '#64748b', textTransform: 'capitalize' }}>{c.tipo}</td>
                        <td style={{ padding: '9px 14px', color: '#64748b', fontSize: 12 }}>{c.opcoes?.join(', ') || '—'}</td>
                        <td style={{ padding: '9px 14px' }}>{c.obrigatorio ? '✅' : '—'}</td>
                        <td style={{ padding: '9px 14px', color: '#64748b' }}>{c.ordem}</td>
                        <td style={{ padding: '9px 14px' }}>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button onClick={() => { setEditandoCampo(c); setCampForm({ nome: c.nome, tipo: c.tipo, opcoes: c.opcoes?.join('\n') ?? '', obrigatorio: c.obrigatorio, ordem: c.ordem }); setShowModalCampo(true) }}
                              style={{ padding: '4px 10px', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 11, cursor: 'pointer', background: '#fff', color: '#374151' }}>Editar</button>
                            <button onClick={() => excluirCampo(c.id)}
                              style={{ padding: '4px 10px', border: '1px solid #fecaca', borderRadius: 6, fontSize: 11, cursor: 'pointer', background: '#fff', color: '#dc2626' }}>Excluir</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <button onClick={() => { setEditandoCampo(null); setCampForm({ nome: '', tipo: 'texto', opcoes: '', obrigatorio: false, ordem: 0 }); setShowModalCampo(true) }}
              style={{ padding: '8px 18px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>
              + Novo campo
            </button>
            {showModalCampo && (
              <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <div style={{ background: '#fff', borderRadius: 14, padding: 28, width: 420, maxWidth: '90vw' }}>
                  <p style={{ fontSize: 15, fontWeight: 600, color: '#0f172a', marginBottom: 18 }}>{editandoCampo ? 'Editar campo' : 'Novo campo'}</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 500, color: '#64748b', marginBottom: 3, textTransform: 'uppercase' as const }}>Nome do campo</label>
                      <input value={campForm.nome} onChange={e => setCampForm(p => ({ ...p, nome: e.target.value }))}
                        style={{ width: '100%', padding: '8px 11px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 13, outline: 'none', boxSizing: 'border-box' as const }} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 500, color: '#64748b', marginBottom: 3, textTransform: 'uppercase' as const }}>Tipo</label>
                      <select value={campForm.tipo} onChange={e => setCampForm(p => ({ ...p, tipo: e.target.value as 'texto'|'numero'|'lista' }))}
                        style={{ width: '100%', padding: '8px 11px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 13, outline: 'none', background: '#fff' }}>
                        <option value="texto">Texto</option>
                        <option value="numero">Número</option>
                        <option value="lista">Lista (seleção)</option>
                      </select>
                    </div>
                    {campForm.tipo === 'lista' && (
                      <div>
                        <label style={{ display: 'block', fontSize: 11, fontWeight: 500, color: '#64748b', marginBottom: 3, textTransform: 'uppercase' as const }}>Opções (uma por linha)</label>
                        <textarea value={campForm.opcoes} onChange={e => setCampForm(p => ({ ...p, opcoes: e.target.value }))} rows={4}
                          style={{ width: '100%', padding: '8px 11px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 13, outline: 'none', resize: 'vertical' as const, fontFamily: 'inherit', boxSizing: 'border-box' as const }}
                          placeholder={'Natal\nPáscoa\nDia das Mães'} />
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: 12 }}>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', fontSize: 11, fontWeight: 500, color: '#64748b', marginBottom: 3, textTransform: 'uppercase' as const }}>Ordem</label>
                        <input type="number" value={campForm.ordem} onChange={e => setCampForm(p => ({ ...p, ordem: parseInt(e.target.value) || 0 }))}
                          style={{ width: '100%', padding: '8px 11px', border: '1px solid #e2e8f0', borderRadius: 7, fontSize: 13, outline: 'none', boxSizing: 'border-box' as const }} />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 18 }}>
                        <input type="checkbox" id="obrig" checked={campForm.obrigatorio} onChange={e => setCampForm(p => ({ ...p, obrigatorio: e.target.checked }))} />
                        <label htmlFor="obrig" style={{ fontSize: 13, color: '#374151' }}>Obrigatório</label>
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 10, marginTop: 20, justifyContent: 'flex-end' }}>
                    <button onClick={() => setShowModalCampo(false)}
                      style={{ padding: '8px 18px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, cursor: 'pointer', background: '#fff', color: '#374151' }}>Cancelar</button>
                    <button onClick={salvarCampo} disabled={campSaving || !campForm.nome.trim()}
                      style={{ padding: '8px 18px', background: campSaving ? '#93c5fd' : '#2563eb', color: '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: campSaving ? 'not-allowed' : 'pointer' }}>
                      {campSaving ? 'Salvando...' : 'Salvar'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeMenu === 'banco_aparelhos' && (
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>📲 Banco de aparelhos</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>
              Clique em uma marca para buscar os modelos no TudoCelular e importar para o banco de dados.
            </p>
            {userEmail !== 'danielcwpolo@gmail.com' ? (
              <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: '20px 24px', color: '#991b1b', fontSize: 13 }}>
                🔒 Esta funcionalidade é restrita ao administrador principal.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 12 }}>
                {MARCAS_SCRAPING.map(m => {
                  const res = marcaResultados[m.slug]
                  const loading = marcaLoading === m.slug
                  return (
                    <div key={m.slug} style={{
                      background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12,
                      padding: '16px 14px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8,
                    }}>
                      <div style={{ fontSize: 28 }}>{m.icon}</div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#1e293b' }}>{m.label}</div>
                      {res && !res.erro && (
                        <div style={{ fontSize: 11, color: '#059669' }}>
                          +{res.novos} novos · {res.jaExistiam} já existiam
                        </div>
                      )}
                      {res?.erro && (
                        <div style={{ fontSize: 11, color: '#dc2626', wordBreak: 'break-all' }}>{res.erro}</div>
                      )}
                      <button
                        disabled={!!marcaLoading}
                        onClick={() => scraperMarca(m.slug)}
                        style={{
                          padding: '6px 10px', fontSize: 12, borderRadius: 7, cursor: marcaLoading ? 'not-allowed' : 'pointer',
                          border: '1px solid #3b82f6', background: loading ? '#eff6ff' : '#2563eb',
                          color: loading ? '#3b82f6' : '#fff', fontWeight: 500,
                        }}
                      >
                        {loading ? '⏳ Buscando…' : 'Buscar'}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

      </div>
    </div>
  )
}
