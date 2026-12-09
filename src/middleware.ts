import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const ROTAS_ADMIN_GERENTE = ['/configuracoes']
const ROTAS_PUBLICAS = ['/login']

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://placeholder.supabase.co',
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? 'placeholder-key',
    {
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookiesToSet: { name: string; value: string; options?: Record<string, unknown> }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options as Parameters<typeof supabaseResponse.cookies.set>[2])
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()
  const path = request.nextUrl.pathname
  const isLoginPage = path === '/login'
  const isRoot = path === '/'
  const isCadastro = path === '/cadastro'
  const isAuthCallback = path.startsWith('/auth/callback')
  // Chamados pela Meta e pela YCloud, sem sessão; cada rota valida a assinatura do evento
  const isWaWebhook = path === '/api/whatsapp/webhook' || path.startsWith('/api/whatsapp/ycloud/')
  // Rotina diária chamada pelo agendador da Vercel, sem sessão; a rota exige o CRON_SECRET
  const isWaCron = path === '/api/whatsapp/lembretes'
  // Relógio da fila de aprovação, chamado pelo pg_cron do Supabase, sem sessão; a rota exige o CRON_SECRET
  const isFilaRelogio = path === '/api/marketing/fila/relogio'
  // TEMPORÁRIO: votação da família (casa de praia), aberta para quem não tem login no sistema
  const isCasaDaPraia = path.startsWith('/casa-da-praia/') || path.startsWith('/api/casa-da-praia/')
  // TEMPORÁRIO: APK do aplicativo da bancada, para o Daniel baixar no celular sem login.
  // Sai daqui junto com o arquivo public/SOS-Bancada.apk, assim que ele avisar que baixou.
  const APK_DA_BANCADA = '/SOS-Bancada.apk'
  const isApkDaBancada = path === APK_DA_BANCADA
  // Endereço digitado à mão no celular: vale com maiúsculas e minúsculas trocadas e pelo atalho /apk
  if (!isApkDaBancada && [APK_DA_BANCADA.toLowerCase(), '/apk'].includes(path.toLowerCase())) {
    const url = request.nextUrl.clone()
    url.pathname = APK_DA_BANCADA
    return NextResponse.redirect(url)
  }

  // Não autenticado — redireciona para login
  if (!user && !isLoginPage && !isRoot && !isCadastro && !isAuthCallback && !isWaWebhook && !isWaCron && !isFilaRelogio && !isCasaDaPraia && !isApkDaBancada) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  // Autenticado na página de login — redireciona para dashboard
  if (user && isLoginPage) {
    const url = request.nextUrl.clone()
    url.pathname = '/dashboard'
    return NextResponse.redirect(url)
  }

  // Verificar papel para rotas restritas
  if (user && ROTAS_ADMIN_GERENTE.some(r => path.startsWith(r))) {
    const { data: perfil } = await supabase.from('perfis').select('papel').eq('id', user.id).single()
    if (perfil && !['admin', 'gerente'].includes(perfil.papel)) {
      const url = request.nextUrl.clone()
      url.pathname = '/dashboard'
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
