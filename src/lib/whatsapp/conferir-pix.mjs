// Conferência das regras do Pix que o agente envia pelo WhatsApp.
// Rodar: node --no-warnings src/lib/whatsapp/conferir-pix.mjs   (o Node 24 carrega o TypeScript direto)
import assert from 'node:assert/strict'
import {
  lerConfigPix, pixConfigurado, chaveNoBanco, chaveParaOCliente, crc16, nomeNoCodigo, codigoCopiaECola,
  mensagensDoPix, situacaoDaOsParaPix, PIX_PADRAO,
} from './pix.ts'

let casos = 0
const igual = (a, b, nota) => { assert.deepEqual(a, b, nota); casos++ }
const certo = (v, nota) => { assert.ok(v, nota); casos++ }

// --- Leitura do cadastro -------------------------------------------------
igual(lerConfigPix(null), PIX_PADRAO, 'sem cadastro: Pix desligado')
igual(pixConfigurado(PIX_PADRAO), false)

const loja = lerConfigPix({ tipo: 'telefone', chave: '(41) 99255-0123', titular: '  Daniel Carvalho   Wargha Polo ', cidade: 'Colombo' })
igual(loja.chave, '41992550123', 'telefone fica só com DDD e número')
igual(loja.titular, 'Daniel Carvalho Wargha Polo')
igual('botao' in loja, false, 'o botão de pagamento do WhatsApp saiu: o provedor não aceita Pix nele')
igual(pixConfigurado(loja), true)
igual(lerConfigPix({ tipo: 'telefone', chave: '+55 41 99255-0123', titular: 'Ana' }).chave, '41992550123', 'DDI digitado sai')
igual(lerConfigPix({ tipo: 'telefone', chave: '99255-0123', titular: 'Ana' }).chave, '', 'telefone sem DDD não serve de chave')
igual(lerConfigPix({ tipo: 'cpf', chave: '123.456.789-09', titular: 'Ana' }).chave, '12345678909')
igual(lerConfigPix({ tipo: 'cpf', chave: '1234', titular: 'Ana' }).chave, '')
igual(lerConfigPix({ tipo: 'cnpj', chave: '12.345.678/0001-95', titular: 'Ana' }).chave, '12345678000195')
igual(lerConfigPix({ tipo: 'email', chave: ' Loja@Exemplo.com ', titular: 'Ana' }).chave, 'loja@exemplo.com')
igual(lerConfigPix({ tipo: 'email', chave: 'sem arroba', titular: 'Ana' }).chave, '')
igual(lerConfigPix({ tipo: 'aleatoria', chave: '123E4567-E12B-12D1-A456-426655440000', titular: 'Ana' }).chave, '123e4567-e12b-12d1-a456-426655440000')
igual(lerConfigPix({ tipo: 'aleatoria', chave: 'abc', titular: 'Ana' }).chave, '')
igual(lerConfigPix({ tipo: 'inventado', chave: '41992550123', titular: 'Ana' }).tipo, 'telefone', 'tipo desconhecido vira telefone')
igual(pixConfigurado(lerConfigPix({ tipo: 'telefone', chave: '41992550123', titular: '' })), false, 'sem titular o agente não envia Pix')

// --- Como a chave aparece ------------------------------------------------
igual(chaveNoBanco(loja), '+5541992550123', 'no código, telefone vai com +55')
igual(chaveParaOCliente(loja), '41992550123', 'para o cliente, do jeito que se digita no banco')
const cpf = lerConfigPix({ tipo: 'cpf', chave: '123.456.789-09', titular: 'Ana' })
igual(chaveNoBanco(cpf), '12345678909')
igual(chaveParaOCliente(cpf), '12345678909')

// --- Código copia e cola -------------------------------------------------
// Exemplo do manual do Banco Central: se o dígito verificador bater, o cálculo está certo
const SEM_CRC = '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304'
igual(crc16(SEM_CRC), '1D3D', 'dígito verificador do exemplo do Banco Central')
igual(
  codigoCopiaECola(lerConfigPix({ tipo: 'aleatoria', chave: '123e4567-e12b-12d1-a456-426655440000', titular: 'Fulano de Tal', cidade: 'Brasília' }), {}),
  SEM_CRC + '1D3D',
  'código sem valor igual ao exemplo do Banco Central',
)

igual(nomeNoCodigo('Daniel Carvalho Wargha Polo'), 'Daniel C Wargha Polo', 'nome com mais de 25 letras abrevia os nomes do meio')
igual(nomeNoCodigo('José da Conceição'), 'Jose da Conceicao', 'sem acentos')
igual(nomeNoCodigo('Maria Aparecida Fernandes de Albuquerque Cavalcanti').length <= 25, true)
igual(nomeNoCodigo('Ana'), 'Ana')

const comValor = codigoCopiaECola(loja, { valor: 280, os: 713 })
certo(comValor.startsWith('000201'), 'começa pelo formato')
certo(comValor.includes('0014br.gov.bcb.pix0114+5541992550123'), 'traz a chave de telefone com +55')
certo(comValor.includes('5406280.00'), 'valor com duas casas e ponto')
certo(comValor.includes('5920Daniel C Wargha Polo'), 'nome do titular em até 25 letras')
certo(comValor.includes('6007COLOMBO'), 'cidade em maiúsculas')
certo(comValor.includes('62090505OS713'), 'identificador com o número da OS')
igual(comValor.slice(-4), crc16(comValor.slice(0, -4)), 'termina no dígito verificador')
certo(/6304[0-9A-F]{4}$/.test(comValor))
certo(codigoCopiaECola(loja, { valor: 49.9 }).includes('540549.90'), 'centavos')
certo(codigoCopiaECola(loja, { valor: 1234.5 }).includes('54071234.50'), 'acima de mil, sem separador de milhar')
certo(codigoCopiaECola(loja, {}).includes('53039865802BR'), 'sem valor, o campo 54 não existe')
igual(codigoCopiaECola(loja, { valor: 0 }), codigoCopiaECola(loja, {}), 'valor zero é o mesmo que sem valor')
certo(comValor.includes('53039865406280.005802BR'), 'o valor fica entre a moeda e o país')
certo(codigoCopiaECola(lerConfigPix({ tipo: 'telefone', chave: '41992550123', titular: 'Ana' }), {}).includes('6006BRASIL'), 'sem cidade cadastrada, vai BRASIL')

// --- Mensagens de texto --------------------------------------------------
// Com valor, o que se copia é o código copia e cola: o banco do cliente já abre com o valor preenchido
const [m1, m2, ...resto] = mensagensDoPix(loja, { valor: 280, os: 713 })
igual(resto.length, 0, 'são duas mensagens')
igual(m2, comValor, 'a segunda mensagem é só o código, sem mais nada')
certo(m1.includes('R$ 280,00') && m1.includes('OS 713'), 'a primeira diz o valor e a OS')
certo(m1.includes('Daniel Carvalho Wargha Polo'), 'e o nome completo do titular, para o cliente conferir')
certo(/copia e cola/i.test(m1), 'e explica onde colar')

const [s1, s2] = mensagensDoPix(loja, { valor: null, os: null })
igual(s2, '41992550123', 'sem valor, a segunda mensagem é só a chave')
certo(s1.includes('celular') && s1.includes('Daniel Carvalho Wargha Polo'))
certo(!s1.includes('R$'), 'sem valor, nenhum valor aparece')
certo(s1 !== m1, 'a explicação com valor é diferente da sem valor: é por ela que se evita o envio repetido')
certo(mensagensDoPix(loja, { valor: 150, os: 713 })[0] !== m1, 'e muda com o valor')
certo(mensagensDoPix(cpf, { valor: null, os: null })[0].includes('CPF'))
certo(mensagensDoPix(lerConfigPix({ tipo: 'aleatoria', chave: '123e4567-e12b-12d1-a456-426655440000', titular: 'Ana' }), { valor: null, os: null })[0].includes('(chave aleatória)'), 'o tipo vai entre parênteses, sem artigo')
igual(mensagensDoPix(loja, { valor: 0, os: 713 })[1], '41992550123', 'valor zero cai na chave simples')
certo(mensagensDoPix(loja, { valor: 150, os: null })[0].includes('R$ 150,00'), 'valor sem OS')
igual(mensagensDoPix(loja, { valor: 150, os: null })[1], codigoCopiaECola(loja, { valor: 150, os: null }), 'valor sem OS também vai no código')

// --- O que cobrar de uma OS ----------------------------------------------
igual(situacaoDaOsParaPix({ status: 'pronta', pago: false, valor_final: 280, valor_orcamento: 300, desconto: 30 }), { situacao: 'cobrar', valor: 250 })
igual(situacaoDaOsParaPix({ status: 'em_reparo', pago: null, valor_final: null, valor_orcamento: 120, desconto: null }), { situacao: 'cobrar', valor: 120 })
igual(situacaoDaOsParaPix({ status: 'pronta', pago: true, valor_final: 280, valor_orcamento: null, desconto: null }), { situacao: 'paga', valor: 0 })
igual(situacaoDaOsParaPix({ status: 'entregue', pago: false, valor_final: 280, valor_orcamento: null, desconto: null }), { situacao: 'encerrada', valor: 0 })
igual(situacaoDaOsParaPix({ status: 'cancelada', pago: false, valor_final: 280, valor_orcamento: null, desconto: null }), { situacao: 'encerrada', valor: 0 })
igual(situacaoDaOsParaPix({ status: 'aguardando_diagnostico', pago: false, valor_final: null, valor_orcamento: null, desconto: null }), { situacao: 'sem_valor', valor: 0 })
igual(situacaoDaOsParaPix({ status: 'pronta', pago: false, valor_final: 50, valor_orcamento: null, desconto: 50 }), { situacao: 'sem_valor', valor: 0 }, 'desconto que zera o valor')

console.log(`pix do agente: ${casos} casos ok`)
