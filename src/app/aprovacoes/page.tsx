// Aprovações deixou de ser página: é uma janela aberta por cima do sistema (src/components/aprovacoes).
// O endereço antigo continua valendo para atalho e favorito: leva ao Dashboard, e o menu lateral abre a janela.
import { redirect } from 'next/navigation'
import { PEDIDO_NO_ENDERECO } from '@/lib/marketing/janelaAprovacoes'

export default function AprovacoesPage() {
  redirect(`/dashboard?${PEDIDO_NO_ENDERECO}=1`)
}
