// Conferência das regras da janela Aprovações (abrir, fechar, confirmações e frases). Tudo em memória.
// Rodar: node --no-warnings src/lib/marketing/conferir-janela-aprovacoes.mjs
import assert from 'node:assert/strict'
import {
  plural, aoPedirParaFechar, mensagemDaAcao, fraseDaBarra, confirmacao, etiquetaDaSituacao, quando, compararComMedia,
  linhaDoReels, linhaDoStory, abrePeloEndereco, enderecoSemOPedido,
} from './janelaAprovacoes.ts'

let feitos = 0
const caso = (nome, fn) => { fn(); feitos++; console.log('ok  ' + nome) }
const AGORA = new Date('2026-12-02T15:00:00Z')        // 12h00 em Brasília

caso('plural', () => {
  assert.equal(plural(1, 'aprovado', 'aprovados'), '1 aprovado')
  assert.equal(plural(2, 'aprovado', 'aprovados'), '2 aprovados')
  assert.equal(plural(0, 'salvo', 'salvos'), '0 salvos')
})

caso('fechar: sem nada marcado fecha direto, por qualquer caminho', () => {
  for (const origem of ['x', 'esc', 'veu', 'voltar'])
    assert.equal(aoPedirParaFechar({ origem, marcados: 0, ocupado: false, confirmacaoAberta: false }), 'fechar')
})

caso('fechar: com itens marcados, pergunta antes', () => {
  for (const origem of ['x', 'esc', 'veu', 'voltar'])
    assert.equal(aoPedirParaFechar({ origem, marcados: 2, ocupado: false, confirmacaoAberta: false }), 'perguntar')
})

caso('fechar: durante uma ação nada fecha, nem com itens marcados', () => {
  for (const origem of ['x', 'esc', 'veu', 'voltar']) {
    assert.equal(aoPedirParaFechar({ origem, marcados: 0, ocupado: true, confirmacaoAberta: false }), 'nada')
    assert.equal(aoPedirParaFechar({ origem, marcados: 3, ocupado: true, confirmacaoAberta: false }), 'nada')
  }
})

caso('fechar: com confirmação aberta, fecha só a confirmação', () => {
  for (const origem of ['esc', 'veu', 'voltar', 'x'])
    assert.equal(aoPedirParaFechar({ origem, marcados: 2, ocupado: false, confirmacaoAberta: true }), 'fechar_confirmacao')
  assert.equal(aoPedirParaFechar({ origem: 'esc', marcados: 0, ocupado: false, confirmacaoAberta: true }), 'fechar_confirmacao')
})

caso('aviso depois de aprovar e descartar: plural certo', () => {
  assert.deepEqual(mensagemDaAcao('aprovar', { feitos: 1 }), { texto: '1 aprovado. Veja o horário em Agendados.', tom: 'certo' })
  assert.deepEqual(mensagemDaAcao('aprovar', { feitos: 2 }), { texto: '2 aprovados. Veja os horários em Agendados.', tom: 'certo' })
  assert.deepEqual(mensagemDaAcao('descartar', { feitos: 1 }), { texto: '1 descartado.', tom: 'certo' })
  assert.deepEqual(mensagemDaAcao('descartar', { feitos: 3 }), { texto: '3 descartados.', tom: 'certo' })
  assert.deepEqual(mensagemDaAcao('cancelar', { feitos: 1 }), { texto: 'Voltou para a aprovação.', tom: 'certo' })
  assert.deepEqual(mensagemDaAcao('tentar_de_novo', { feitos: 1 }), { texto: 'Vai ser publicado em instantes.', tom: 'certo' })
})

caso('aviso depois de publicar agora: uma frase por resultado', () => {
  assert.deepEqual(mensagemDaAcao('publicar_agora', { feitos: 1, resultado: 'publicado' }), { texto: 'Publicado no Instagram.', tom: 'certo' })
  assert.equal(mensagemDaAcao('publicar_agora', { feitos: 1, resultado: 'aguardando_meta' }).texto,
    'O Instagram ainda está processando o vídeo. Ele sai sozinho em alguns minutos.')
  assert.deepEqual(mensagemDaAcao('publicar_agora', { feitos: 1, resultado: 'falhou' }), { texto: 'A publicação falhou. Veja o motivo no item.', tom: 'erro' })
  assert.equal(mensagemDaAcao('publicar_agora', { feitos: 1, resultado: 'vai_tentar_de_novo' }).texto,
    'O Instagram recusou agora; o sistema vai tentar de novo sozinho.')
})

caso('aviso: item recusado vira erro e o motivo aparece; sem nada a dizer, não há aviso', () => {
  assert.deepEqual(mensagemDaAcao('aprovar', { feitos: 1, recusados: [{ motivo: '"OS 9" está como publicado; a ação não se aplica.' }] }),
    { texto: '1 aprovado. Veja o horário em Agendados. "OS 9" está como publicado; a ação não se aplica.', tom: 'erro' })
  assert.deepEqual(mensagemDaAcao('aprovar', { feitos: 0, recusados: [{ motivo: 'Item não encontrado.' }] }), { texto: 'Item não encontrado.', tom: 'erro' })
  assert.equal(mensagemDaAcao('aprovar', { feitos: 0 }), null)
  assert.equal(mensagemDaAcao('publicar_agora', { feitos: 1 }), null)
})

caso('frase da barra de ações', () => {
  assert.deepEqual(fraseDaBarra(0, 3), { forte: '', resto: 'Marque os stories que você já conferiu.' })
  assert.deepEqual(fraseDaBarra(1, 3), { forte: '1 de 3', resto: ' marcado. O que for aprovado entra no próximo horário da grade.' })
  assert.deepEqual(fraseDaBarra(2, 3), { forte: '2 de 3', resto: ' marcados. O que for aprovado entra no próximo horário da grade.' })
})

caso('confirmação de publicar agora', () => {
  const c = confirmacao({ tipo: 'publicar', titulo: 'OS 1234 · Moto G54' })
  assert.equal(c.titulo, 'Publicar “OS 1234 · Moto G54” no Instagram agora?')
  assert.equal(c.texto, 'Sai na hora, sem esperar o horário da grade. Pode levar até um minuto.')
  assert.deepEqual(c.botoes, [{ rotulo: 'Cancelar', estilo: 'comum', confirma: false }, { rotulo: 'Publicar agora', estilo: 'principal', confirma: true }])
})

caso('confirmação de descartar: plural e botão vermelho', () => {
  assert.equal(confirmacao({ tipo: 'descartar', quantos: 1 }).titulo, 'Descartar 1 item?')
  const c = confirmacao({ tipo: 'descartar', quantos: 2 })
  assert.equal(c.titulo, 'Descartar 2 itens?')
  assert.equal(c.texto, 'A gravação no computador da loja não é apagada.')
  assert.deepEqual(c.botoes, [{ rotulo: 'Cancelar', estilo: 'comum', confirma: false }, { rotulo: 'Descartar', estilo: 'perigo', confirma: true }])
})

caso('confirmação de fechar: o botão principal é o que NÃO fecha', () => {
  const c = confirmacao({ tipo: 'fechar', quantos: 2 })
  assert.equal(c.titulo, 'Fechar sem aprovar?')
  assert.equal(c.texto, 'Você marcou 2 stories e ainda não aprovou. Se fechar, a marcação se perde; os stories continuam em Para aprovar.')
  assert.deepEqual(c.botoes, [{ rotulo: 'Fechar sem aprovar', estilo: 'comum', confirma: true }, { rotulo: 'Continuar aqui', estilo: 'principal', confirma: false }])
  assert.equal(confirmacao({ tipo: 'fechar', quantos: 1 }).texto,
    'Você marcou 1 story e ainda não aprovou. Se fechar, a marcação se perde; o story continua em Para aprovar.')
})

caso('quando: hoje, amanhã, ontem e outro dia, na hora de Brasília', () => {
  assert.equal(quando('2026-12-02T21:00:00Z', AGORA), 'Hoje às 18h00')
  assert.equal(quando('2026-12-03T10:30:00Z', AGORA), 'Amanhã às 7h30')
  assert.equal(quando('2026-12-01T15:00:00Z', AGORA), 'Ontem às 12h00')
  assert.match(quando('2026-11-28T15:00:00Z', AGORA), /^sáb\., 28\/11 às 12h00$/)
  assert.equal(quando(null, AGORA), '')
  // 23h30 de Brasília do dia 2 ainda é "hoje", mesmo já sendo dia 3 em UTC
  assert.equal(quando('2026-12-03T02:30:00Z', AGORA), 'Hoje às 23h30')
})

caso('etiqueta de situação', () => {
  const base = { agendado_para: '2026-12-02T21:00:00Z', publicado_em: '2026-12-02T10:30:00Z', erro: null, atrasado: false }
  assert.equal(etiquetaDaSituacao({ ...base, situacao: 'pendente' }, AGORA), null)
  assert.deepEqual(etiquetaDaSituacao({ ...base, situacao: 'aprovado' }, AGORA), { tom: 'verde', icone: 'ti-calendar', texto: 'Hoje às 18h00' })
  assert.deepEqual(etiquetaDaSituacao({ ...base, situacao: 'aprovado', atrasado: true, agendado_para: '2026-12-02T15:00:00Z' }, AGORA),
    { tom: 'vermelha', icone: 'ti-alert-triangle', texto: 'Hoje às 12h00 · atrasado' })
  assert.deepEqual(etiquetaDaSituacao({ ...base, situacao: 'publicando' }, AGORA), { tom: 'ambar', icone: 'ti-loader-2', texto: 'Publicando…' })
  assert.deepEqual(etiquetaDaSituacao({ ...base, situacao: 'publicado' }, AGORA), { tom: 'verde', icone: 'ti-check', texto: 'Publicado · Hoje às 7h30' })
  assert.deepEqual(etiquetaDaSituacao({ ...base, situacao: 'falhou', erro: 'vídeo recusado' }, AGORA), { tom: 'falha', icone: 'ti-alert-triangle', texto: 'Falhou: vídeo recusado' })
  assert.equal(etiquetaDaSituacao({ ...base, situacao: 'falhou' }, AGORA).texto, 'Falhou: motivo não informado')
})

caso('comparação com a média: as mesmas frases de antes', () => {
  assert.deepEqual(compararComMedia({ atual: 32, media: 31 }), { tom: 'acima', texto: '▲ 1 acima da média das semanas anteriores (31)' })
  assert.deepEqual(compararComMedia({ atual: 20, media: 31.5 }), { tom: 'abaixo', texto: '▼ 11,5 abaixo da média das semanas anteriores (31,5)' })
  assert.deepEqual(compararComMedia({ atual: 31, media: 31 }), { tom: 'neutro', texto: 'igual à média das semanas anteriores (31)' })
  assert.deepEqual(compararComMedia({ atual: 5, media: null }), { tom: 'neutro', texto: 'ainda sem semanas anteriores para comparar' })
  assert.deepEqual(compararComMedia({ atual: null, media: 12 }), { tom: 'neutro', texto: 'ainda sem semanas anteriores para comparar' })
})

caso('linha do Reels: o que pesa (compartilhar, salvar) separado do sinal fraco, com plural', () => {
  assert.deepEqual(linhaDoReels({ compartilhamentos: 1, salvos: 2, curtidas: 1, comentarios: 0 }),
    { fortes: '1 compartilhamento · 2 salvos', fracos: '1 curtida · 0 comentários' })
  assert.deepEqual(linhaDoReels({ compartilhamentos: 0, salvos: 1, curtidas: 14, comentarios: 1 }),
    { fortes: '0 compartilhamentos · 1 salvo', fracos: '14 curtidas · 1 comentário' })
})

caso('linha do story: "<5" nunca vira número; visitas e respostas só quando existem', () => {
  assert.deepEqual(linhaDoStory({ poucos: true, alcance: null, views: null, saidas: 0, avancou: 0, visitas: 0, respostas: 0 }),
    { antes: '', alcance: null, resto: 'Menos de 5 espectadores (o Instagram não informa o número)' })
  assert.deepEqual(linhaDoStory({ poucos: false, alcance: 41, views: 52, saidas: 9, avancou: 30, visitas: 0, respostas: 0 }),
    { antes: 'visto 52 vezes por ', alcance: '41', resto: ' pessoas · 9 saíram · 30 pularam para o próximo' })
  assert.deepEqual(linhaDoStory({ poucos: false, alcance: 41, views: 52, saidas: 9, avancou: 30, visitas: 1, respostas: 2 }),
    { antes: 'visto 52 vezes por ', alcance: '41', resto: ' pessoas · 9 saíram · 30 pularam para o próximo · 1 visita ao perfil · 2 respostas' })
  assert.equal(linhaDoStory({ poucos: false, alcance: 41, views: 52, saidas: 9, avancou: 30, visitas: 3, respostas: 1 }).resto,
    ' pessoas · 9 saíram · 30 pularam para o próximo · 3 visitas ao perfil · 1 resposta')
})

caso('linha do story: singular de cada número e story sem contagem de exibições', () => {
  assert.deepEqual(linhaDoStory({ poucos: false, alcance: 1, views: 1, saidas: 1, avancou: 1, visitas: 0, respostas: 0 }),
    { antes: 'visto 1 vez por ', alcance: '1', resto: ' pessoa · 1 saiu · 1 pulou para o próximo' })
  assert.deepEqual(linhaDoStory({ poucos: false, alcance: 12, views: 16, saidas: 0, avancou: 12, visitas: 0, respostas: 0 }),
    { antes: 'visto 16 vezes por ', alcance: '12', resto: ' pessoas · 0 saíram · 12 pularam para o próximo' })
  // Sem o total de exibições, a frase não inventa "visto 0 vezes"
  assert.deepEqual(linhaDoStory({ poucos: false, alcance: 7, views: null, saidas: 2, avancou: 3, visitas: 0, respostas: 0 }),
    { antes: '', alcance: '7', resto: ' pessoas viram · 2 saíram · 3 pularam para o próximo' })
  assert.equal(linhaDoStory({ poucos: false, alcance: 1, views: 0, saidas: 0, avancou: 0, visitas: 0, respostas: 0 }).resto,
    ' pessoa viu · 0 saíram · 0 pularam para o próximo')
})

caso('endereço antigo: /dashboard?aprovacoes=1 abre a janela e o pedido sai do endereço', () => {
  assert.equal(abrePeloEndereco('?aprovacoes=1'), true)
  assert.equal(abrePeloEndereco('?x=2&aprovacoes=1'), true)
  assert.equal(abrePeloEndereco(''), false)
  assert.equal(abrePeloEndereco('?aprovacoes=0'), false)
  assert.equal(abrePeloEndereco('?outra=aprovacoes'), false)
  assert.equal(enderecoSemOPedido('/dashboard', '?aprovacoes=1', ''), '/dashboard')
  assert.equal(enderecoSemOPedido('/dashboard', '?x=2&aprovacoes=1', '#topo'), '/dashboard?x=2#topo')
  assert.equal(enderecoSemOPedido('/os', '', ''), '/os')
})

console.log(`\n${feitos} conferências passaram`)
