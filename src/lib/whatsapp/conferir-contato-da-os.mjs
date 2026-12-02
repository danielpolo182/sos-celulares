// Conferência das regras do botão de WhatsApp da OS.
// Rodar: node --no-warnings src/lib/whatsapp/conferir-contato-da-os.mjs   (o Node 24 carrega o TypeScript direto)
import assert from 'node:assert/strict'
import { eventoDoStatus, linkDoAplicativo, caminhoDoContato } from './contatoDaOs.ts'

let casos = 0
const igual = (a, b, nota) => { assert.deepEqual(a, b, nota); casos++ }

// Só três status têm modelo aprovado na Meta
igual(eventoDoStatus('aberta'), 'entrada')
igual(eventoDoStatus('pronta'), 'pronta')
igual(eventoDoStatus('entregue'), 'entregue')
for (const s of ['em_andamento', 'em_reparo', 'aguardando_peca', 'cancelada', '', 'qualquer']) igual(eventoDoStatus(s), null, s)

// Link do aplicativo, igual ao que o botão sempre abriu
igual(linkDoAplicativo('(41) 99255-0123', 'Olá, Ana!\nOS 1'), 'https://wa.me/5541992550123?text=Ol%C3%A1%2C%20Ana!%0AOS%201')
igual(linkDoAplicativo('5541992550123', 'oi'), 'https://wa.me/5541992550123?text=oi', 'número que já vem com 55 não ganha outro')
igual(linkDoAplicativo('4133334444', 'oi'), 'https://wa.me/554133334444?text=oi', 'fixo')
igual(linkDoAplicativo(null, 'oi'), 'https://wa.me/?text=oi', 'sem telefone: o WhatsApp deixa escolher o contato')

// Por onde a mensagem sai, conforme a janela de 24 horas e a existência de modelo
igual(caminhoDoContato({ janelaAberta: true, temModelo: true }), 'texto', 'dentro das 24 h: texto livre, editável')
igual(caminhoDoContato({ janelaAberta: true, temModelo: false }), 'texto')
igual(caminhoDoContato({ janelaAberta: false, temModelo: true }), 'modelo', 'fora das 24 h com modelo: aviso aprovado')
igual(caminhoDoContato({ janelaAberta: false, temModelo: false }), 'aplicativo', 'fora das 24 h sem modelo: só pelo aplicativo')

console.log(`contato da OS: ${casos} casos ok`)
