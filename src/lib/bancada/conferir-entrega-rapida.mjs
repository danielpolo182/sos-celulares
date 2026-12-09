// Conferência das regras da aba Entregar da bancada (entrega rápida, pelo número da OS).
// Rodar: node --no-warnings src/lib/bancada/conferir-entrega-rapida.mjs   (o Node 24 carrega o TypeScript direto)
import assert from 'node:assert/strict'
import {
  lerValor, valorDaOS, textoDoValor, finalDoTelefone, situacaoParaEntrega, podeConcluir, corpoDaEntrega,
  rotuloDeConcluir, pediuLogin, entregaGravada, mudancaDaOS,
} from './entregaRapida.ts'

let casos = 0
const igual = (a, b, nota) => { assert.deepEqual(a, b, nota); casos++ }

// Valor digitado: vírgula ou ponto como decimal, ponto de milhar, nunca negativo
igual(lerValor('230'), 230)
igual(lerValor('230,5'), 230.5)
igual(lerValor('230.50'), 230.5, 'teclado numérico do Android digita ponto: é decimal, não 23050')
igual(lerValor('230.5'), 230.5)
igual(lerValor('1.230,50'), 1230.5, 'com vírgula, o ponto é de milhar')
igual(lerValor('1.230'), 1230, 'ponto seguido de três dígitos é de milhar')
igual(lerValor(' 230 '), 230)
igual(lerValor('0'), 0)
igual(lerValor('230,505'), 230.51, 'arredonda a centavos')
for (const ruim of ['', '   ', 'abc', '-5', '1,2,3', '1.2.3', '12a']) igual(Number.isNaN(lerValor(ruim)), true, `"${ruim}" não é valor`)

// Valor combinado na OS: final (ou orçamento) menos o desconto, nunca abaixo de zero
igual(valorDaOS({ valor_final: 300, valor_orcamento: 250, desconto: 20 }), 280)
igual(valorDaOS({ valor_final: null, valor_orcamento: 250, desconto: null }), 250)
igual(valorDaOS({ valor_final: null, valor_orcamento: null, desconto: null }), 0)
igual(valorDaOS({ valor_final: 50, valor_orcamento: null, desconto: 80 }), 0)

// Como o valor aparece no campo: OS sem valor deixa o campo vazio
igual(textoDoValor(0), '')
igual(textoDoValor(230), '230,00')
igual(textoDoValor(1230.5), '1230,50')
igual(lerValor(textoDoValor(1230.5)), 1230.5, 'o que o campo mostra é lido de volta igual')

// Só o final do telefone vai para a tela
igual(finalDoTelefone('(41) 99255-0123'), 'final 0123')
igual(finalDoTelefone(null), '')
igual(finalDoTelefone('123'), '')

// Entregue e cancelada não entregam de novo; fora de "pronta" pede conferência
igual(situacaoParaEntrega('entregue'), 'bloqueada')
igual(situacaoParaEntrega('cancelada'), 'bloqueada')
igual(situacaoParaEntrega('pronta'), 'pronta')
for (const s of ['em_reparo', 'aberta', 'aguardando_peca', '']) igual(situacaoParaEntrega(s), 'conferir', s)

// Quando o botão de concluir libera
igual(podeConcluir({ status: 'entregue', jaPaga: true, valorTexto: '230', forma: 'pix' }), false, 'bloqueada nunca conclui')
igual(podeConcluir({ status: 'pronta', jaPaga: true, valorTexto: '', forma: null }), true, 'já paga: só concluir')
igual(podeConcluir({ status: 'pronta', jaPaga: false, valorTexto: '', forma: 'pix' }), false, 'sem valor não libera')
igual(podeConcluir({ status: 'pronta', jaPaga: false, valorTexto: 'abc', forma: 'pix' }), false)
igual(podeConcluir({ status: 'pronta', jaPaga: false, valorTexto: '0', forma: null }), true, 'zero digitado: sem cobrança')
igual(podeConcluir({ status: 'pronta', jaPaga: false, valorTexto: '230', forma: null }), false, 'com valor, precisa da forma')
igual(podeConcluir({ status: 'em_reparo', jaPaga: false, valorTexto: '230', forma: 'debito' }), true, 'fora de pronta avisa, mas deixa')

// O que vai para a rota de entrega
const base = { osId: 'os-1', jaPaga: false, valorTexto: '230', forma: null, parcelas: 1, maxParcelas: 10 }
igual(corpoDaEntrega({ ...base, jaPaga: true, forma: 'pix' }), { osId: 'os-1', valor: 0 }, 'já paga não cobra de novo')
igual(corpoDaEntrega({ ...base, valorTexto: '0', forma: 'dinheiro' }), { osId: 'os-1', valor: 0 }, 'zero: sem cobrança')
igual(corpoDaEntrega({ ...base, forma: 'pix' }), { osId: 'os-1', valor: 230, forma: 'pix', parcelas: 1, pixConferidoNaMao: true })
igual(corpoDaEntrega({ ...base, forma: 'dinheiro' }), { osId: 'os-1', valor: 230, forma: 'dinheiro', parcelas: 1, valorRecebido: 230 })
igual(corpoDaEntrega({ ...base, forma: 'debito', parcelas: 5 }), { osId: 'os-1', valor: 230, forma: 'debito', parcelas: 1 }, 'débito não parcela')
igual(corpoDaEntrega({ ...base, forma: 'credito', parcelas: 3 }), { osId: 'os-1', valor: 230, forma: 'credito', parcelas: 3 })
igual(corpoDaEntrega({ ...base, forma: 'credito', parcelas: 0 }).parcelas, 1)
igual(corpoDaEntrega({ ...base, forma: 'credito', parcelas: 99 }).parcelas, 10)
igual(corpoDaEntrega({ ...base, forma: 'credito', parcelas: 2.7 }).parcelas, 2)
igual(corpoDaEntrega({ ...base, forma: 'credito', parcelas: NaN }).parcelas, 1)

// Ponto de milhar só vale com grupos certos: senão um dígito a mais vira outro valor sem ninguém ver
igual(lerValor('230.500'), 230500, 'ponto com três dígitos é milhar; o botão mostra o valor lido')
igual(lerValor('1.230.500'), 1230500)
igual(lerValor('0230'), 230)
igual(lerValor('0.50'), 0.5)
for (const ruim of ['0.500', '1234.567', '1.2,50', '12.34,5', '01.230', '1234.567,00']) igual(Number.isNaN(lerValor(ruim)), true, `"${ruim}" não é valor`)

// O botão de concluir mostra o valor que o sistema entendeu
igual(rotuloDeConcluir({ jaPaga: false, valorTexto: '230,5' }), 'Concluir entrega · R$ 230,50')
igual(rotuloDeConcluir({ jaPaga: false, valorTexto: '230.500' }), 'Concluir entrega · R$ 230.500,00', 'um zero a mais aparece no botão')
igual(rotuloDeConcluir({ jaPaga: false, valorTexto: '0' }), 'Concluir sem cobrança')
igual(rotuloDeConcluir({ jaPaga: true, valorTexto: '230' }), 'Concluir sem cobrança')
igual(rotuloDeConcluir({ jaPaga: false, valorTexto: '' }), 'Concluir entrega')

// Sessão caída: o sistema redireciona a chamada para /login em vez de responder 401
igual(pediuLogin({ status: 401, redirected: false, url: 'https://www.octaos.com.br/api/bancada' }), true)
igual(pediuLogin({ status: 405, redirected: true, url: 'https://www.octaos.com.br/login' }), true, 'POST redirecionado para o login')
igual(pediuLogin({ status: 200, redirected: true, url: 'https://www.octaos.com.br/login?x=1' }), true)
igual(pediuLogin({ status: 200, redirected: false, url: 'https://www.octaos.com.br/api/os/entregar' }), false)
igual(pediuLogin({ status: 500, redirected: false, url: 'https://www.octaos.com.br/api/os/entregar' }), false)
igual(pediuLogin({ status: 200, redirected: true, url: 'https://www.octaos.com.br/api/outra' }), false)
igual(pediuLogin({ status: 200, redirected: true, url: '' }), false)

// Entrega só é dada como feita com a confirmação da rota, não com qualquer resposta 2xx
igual(entregaGravada(true, { ok: true, numero: 7 }), true)
igual(entregaGravada(true, { numero: 7 }), false)
igual(entregaGravada(true, null), false)
igual(entregaGravada(true, '<html>'), false)
igual(entregaGravada(false, { ok: true }), false)

// A OS é relida antes de concluir: o cartão pode ter ficado horas na tela
const lida = { id: 'os-1', numero: 7, status: 'pronta', pago: false, valor_final: 230, valor_orcamento: null, desconto: null }
igual(mudancaDaOS(lida, { ...lida }), 'igual')
igual(mudancaDaOS(lida, { ...lida, valor_final: null, valor_orcamento: 250, desconto: 20 }), 'igual', 'mesmo valor a cobrar por outro caminho')
igual(mudancaDaOS(lida, { ...lida, valor_final: 280 }), 'mudou', 'valor alterado no computador')
igual(mudancaDaOS(lida, { ...lida, pago: true }), 'mudou', 'foi paga no computador')
igual(mudancaDaOS(lida, { ...lida, status: 'em_reparo' }), 'mudou')
igual(mudancaDaOS(lida, { ...lida, status: 'entregue' }), 'bloqueada')
igual(mudancaDaOS(lida, { ...lida, status: 'cancelada' }), 'bloqueada')
igual(mudancaDaOS(lida, null), 'sumiu')

console.log(`entrega rápida: ${casos} casos ok`)
