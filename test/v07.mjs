/**
 * Teste da 0.7.0 sem rede: filtros e referência, cancelar pedido, extrato, renomear, chave de teste (sandbox), SMS (intervalo),
 * instâncias de WhatsApp pela API de conta e erros comuns. A API é um servidor falso em memória (fetchImpl); nenhuma chave
 * real, nenhuma chamada ao site. Sai com código 1 se alguma verificação falhar.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../dist/server.js';

/** Nomes que nunca podem aparecer em texto do pacote. Guardados em base64 para não ficarem legíveis no repositório. */
const NOMES = new RegExp(Buffer.from('aXByb3lhbHxwcm94eS0/c2VsbGVyfHByb3h5LT9jaGVhcHxwcm94eS0/aXB2NHx0ZWxlaW58c2V1Y2hpcHxjaGlwbWFzc2F8Z2VlbGFya3xncml6emx5fDVzaW18c21zcG9vbA==', 'base64').toString(), 'i');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
const failed = [];
const check = (label, cond, extra = '') => {
  if (cond) { passed++; console.log('  ok    ' + label); }
  else { failed.push(label); console.log('  FALHOU ' + label + (extra ? ' → ' + String(extra).slice(0, 300) : '')); }
};


/** Sobe o MCP de verdade (em memória) contra uma API falsa. `routes`: [método, regex do caminho, função]. */
async function boot({ site = 'br', limit = 0, routes = [], write = true } = {}) {
  const calls = [];
  const sleeps = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    const p = u.pathname.replace('/api/v1', '');
    const call = { method, path: p, query: Object.fromEntries(u.searchParams), body: init.body ? JSON.parse(init.body) : null, key: init.headers?.['Idempotency-Key'] ?? null };
    calls.push(call);
    if (method === 'POST' && p === '/proxies/0/test') {
      return new Response(JSON.stringify(write ? { error: 'not_found', message: 'x' } : { error: 'forbidden', message: 'read' }), { status: write ? 404 : 403, headers: { 'content-type': 'application/json' } });
    }
    for (const [m, re, fn] of routes) {
      if (m === method && re.test(p)) {
        const r = await fn(call, calls.filter((c) => c.method === method && re.test(c.path)).length);
        if (r instanceof Error) throw r;
        return new Response(r.empty ? '' : JSON.stringify(r.json ?? null), { status: r.status ?? 200, headers: { 'content-type': 'application/json', ...(r.headers ?? {}) } });
      }
    }
    return new Response(JSON.stringify({ error: 'not_found', message: 'rota sem resposta no teste: ' + method + ' ' + p }), { status: 404, headers: { 'content-type': 'application/json' } });
  };
  const { server, tools } = await createServer({ token: 'pb_teste', site, spendLimitBrl: limit, fetchImpl, sleep: async (ms) => { sleeps.push(ms); } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 't', version: '1' });
  await client.connect(b);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { text: r.content[0].text, error: !!r.isError, raw: r };
  };
  const posts = (re) => calls.filter((c) => c.method === 'POST' && re.test(c.path));
  return { call, calls, sleeps, tools, client, posts };
}
const ok200 = (json, status = 200) => ({ status, json });


// ───────────────────────── ferramentas registradas ─────────────────────────
console.log('\n# Ferramentas registradas');
{
  const t = await boot({ limit: 1000 });
  const novas = ['cancelar_pedido', 'extrato_carteira', 'renomear_proxy', 'instancia_whatsapp_listar', 'instancia_whatsapp_ver', 'instancia_whatsapp_criar', 'instancia_whatsapp_cancelar', 'instancia_whatsapp_nova_chave'];
  check('as 8 ferramentas novas existem (.com.br, escrita)', novas.every((n) => t.tools.includes(n)), novas.filter((n) => !t.tools.includes(n)).join(','));
  const ro = await boot({ write: false });
  check('só leitura: extrato e instâncias (consulta) aparecem; cancelar, renomear e criar não', ['extrato_carteira', 'instancia_whatsapp_listar', 'instancia_whatsapp_ver'].every((n) => ro.tools.includes(n)) && ['cancelar_pedido', 'renomear_proxy', 'instancia_whatsapp_criar', 'instancia_whatsapp_cancelar', 'instancia_whatsapp_nova_chave'].every((n) => !ro.tools.includes(n)));
  const es = await boot({ site: 'es' });
  check('.es: tem cancelar_pedido, extrato_carteira e renomear_proxy; não tem as instâncias de WhatsApp', ['cancelar_pedido', 'extrato_carteira', 'renomear_proxy'].every((n) => es.tools.includes(n)) && !es.tools.some((n) => n.startsWith('instancia_whatsapp')));
  const tools = (await t.client.listTools()).tools;
  const desc = (n) => tools.find((x) => x.name === n)?.description ?? '';
  check('as descrições do webhook dizem que é o aviso da conta inteira (pedidos, proxies, depósitos)', /order\.delivered/.test(desc('numero_virtual_webhook_salvar')) && /conta/.test(desc('numero_virtual_webhook_ver')));
}

// ───────────────────────── filtros, referência, renomear ─────────────────────────
console.log('\n# Filtros, referência e renomear');
{
  const t = await boot({
    limit: 500,
    routes: [
      ['GET', /^\/proxies$/, () => ok200({ data: [], meta: {} })],
      ['GET', /^\/orders$/, () => ok200({ data: [], meta: {} })],
      ['GET', /^\/quote$/, () => ok200({ data: { currency: 'BRL', total_brl: 50, available: true } })],
      ['POST', /^\/orders$/, () => ok200({ data: { number: 'PB1', reference: 'cliente-8812', status: 'delivered', proxies: [{ id: 5, reference: 'cliente-8812' }] } }, 201)],
      ['PATCH', /^\/proxies\/5$/, (c) => ok200({ data: { id: 5, label: c.body.label } })],
    ],
  });
  await t.call('listar_proxies', { status: 'active', referencia: 'cliente-8812', plano: 'isp-br-30d', pais: 'br', vence_antes: '2026-12-31', vence_depois: '2026-12-01', criado_depois: '2026-11-01', por_pagina: 50, pagina: 2 });
  let q = t.calls.at(-1).query;
  check('listar_proxies: filtros vão com os nomes da API (reference, sku, country em maiúsculas, datas)', q.status === 'active' && q.reference === 'cliente-8812' && q.sku === 'isp-br-30d' && q.country === 'BR' && q.expires_before === '2026-12-31' && q.expires_after === '2026-12-01' && q.created_after === '2026-11-01' && q.per_page === '50' && q.page === '2', JSON.stringify(q));
  await t.call('listar_proxies', {});
  check('listar_proxies sem filtro: 100 por página como antes', t.calls.at(-1).query.per_page === '100' && Object.keys(t.calls.at(-1).query).length === 1, JSON.stringify(t.calls.at(-1).query));
  await t.call('listar_pedidos', { status: 'delivered', referencia: 'cliente-8812', plano: 'isp-br-30d', criado_depois: '2026-12-01', atualizado_desde: '2026-12-04' });
  q = t.calls.at(-1).query;
  check('listar_pedidos: referência, plano e datas', q.reference === 'cliente-8812' && q.sku === 'isp-br-30d' && q.created_after === '2026-12-01' && q.updated_since === '2026-12-04' && q.status === 'delivered', JSON.stringify(q));
  await t.call('listar_pedidos', {});
  check('listar_pedidos sem filtro: nada além do que já era (sem per_page)', Object.keys(t.calls.at(-1).query).length === 0, JSON.stringify(t.calls.at(-1).query));
  const antes = t.calls.length;
  const bad = await t.call('listar_proxies', { vence_antes: '31/12/2026' });
  check('data fora do formato AAAA-MM-DD é recusada antes da API', bad.error && t.calls.length === antes);
  const r = await t.call('comprar', { plano: 'isp-br-30d', referencia: 'cliente-8812', confirmar: true });
  const o = t.posts(/^\/orders$/)[0];
  check('comprar: reference no corpo, e a chave igual no cabeçalho e no corpo', o?.body.reference === 'cliente-8812' && o.key && o.key === o.body.idempotency_key, JSON.stringify(o));
  check('comprar: a referência volta na resposta', /cliente-8812/.test(r.text));
  const rn = await t.call('renomear_proxy', { proxy_id: 5, nome: 'Loja do cliente 8812' });
  check('renomear_proxy: PATCH /proxies/5 com label', t.calls.at(-1).method === 'PATCH' && t.calls.at(-1).body.label === 'Loja do cliente 8812' && /Loja do cliente 8812/.test(rn.text), JSON.stringify(t.calls.at(-1)));
  const long = await t.call('renomear_proxy', { proxy_id: 5, nome: 'x'.repeat(81) });
  check('renomear_proxy: nome com mais de 80 letras é recusado antes da API', long.error && !t.calls.some((c) => c.body?.label === 'x'.repeat(81)));
  const t2 = await boot({ routes: [['PATCH', /^\/proxies\/9$/, () => ok200({ error: 'not_found', message: 'Não encontrado.' }, 404)]] });
  const nf = await t2.call('renomear_proxy', { proxy_id: 9, nome: 'a' });
  check('renomear_proxy 404: repassa o motivo', nf.error && /not_found/.test(nf.text));
}

// ───────────────────────── cancelar pedido ─────────────────────────
console.log('\n# Cancelar pedido');
{
  let paid = false;
  const t = await boot({
    routes: [
      ['GET', /^\/orders\/PB26AAA$/, () => ok200({ data: { number: 'PB26AAA', status: 'awaiting_payment' } })],
      ['POST', /^\/orders\/PB26AAA\/cancel$/, () => (paid ? ok200({ error: 'not_possible', message: 'Pedido já pago: fale com o suporte.' }, 422) : ok200({ data: { number: 'PB26AAA', status: 'canceled' } }))],
    ],
  });
  let r = await t.call('cancelar_pedido', { numero: 'PB26AAA' });
  check('sem confirmar: mostra o pedido e não cancela', !t.posts(/cancel$/).length && /Nada foi cancelado/.test(r.text) && /awaiting_payment/.test(r.text), r.text.slice(0, 200));
  r = await t.call('cancelar_pedido', { numero: 'PB26AAA', confirmar: true });
  check('com confirmar: POST /orders/{n}/cancel e mostra canceled', t.posts(/cancel$/).length === 1 && /canceled/.test(r.text));
  paid = true;
  r = await t.call('cancelar_pedido', { numero: 'PB26AAA', confirmar: true });
  check('pedido já pago (422 not_possible): não repete e repassa o motivo', t.posts(/cancel$/).length === 2 && r.error && /not_possible/.test(r.text) && /suporte/.test(r.text));
  const t2 = await boot({ routes: [['POST', /cancel$/, () => ok200({ error: 'not_found', message: 'x' }, 404)]] });
  r = await t2.call('cancelar_pedido', { numero: 'PB26ZZZ', confirmar: true });
  check('pedido de outra conta ou inexistente (404): repassa', r.error && /not_found/.test(r.text));
}

// ───────────────────────── extrato da carteira ─────────────────────────
console.log('\n# Extrato da carteira');
{
  const t = await boot({ routes: [['GET', /^\/wallet\/transactions$/, () => ok200({ data: [{ id: 1, type: 'order_payment', amount_brl: -50, balance_after_brl: 150 }], meta: { balance_brl: 150, total: 1 } })]] });
  const r = await t.call('extrato_carteira', { direcao: 'out', tipo: 'order_payment', de: '2026-12-01', ate: '2026-12-05', por_pagina: 20, pagina: 1 });
  const q = t.calls.at(-1).query;
  check('extrato: direction, type, from, to, per_page, page', q.direction === 'out' && q.type === 'order_payment' && q.from === '2026-12-01' && q.to === '2026-12-05' && q.per_page === '20' && q.page === '1', JSON.stringify(q));
  check('extrato: mostra os lançamentos com saldo depois', /balance_after_brl/.test(r.text) && /150/.test(r.text));
  const bad = await t.call('extrato_carteira', { direcao: 'sideways' });
  check('direção inválida é recusada', bad.error);
  const es = await boot({ site: 'es', routes: [['GET', /^\/wallet\/transactions$/, () => ok200({ data: [], meta: {} })]] });
  await es.call('extrato_carteira', {});
  check('.es consulta o extrato igual', es.calls.at(-1).path === '/wallet/transactions');
  const t401 = await boot({ routes: [['GET', /^\/wallet\/transactions$/, () => ok200({ error: 'product_not_allowed', message: 'Carteira não liberada para esta chave.' }, 403)]] });
  const e = await t401.call('extrato_carteira', {});
  check('chave sem o produto carteira (403 product_not_allowed): orienta a ajustar a chave', e.error && /Carteira não liberada/.test(e.text) && /API Keys/.test(e.text));
}

// ───────────────────────── chave de teste (sandbox) ─────────────────────────
console.log('\n# Chave de teste (sandbox)');
{
  const t = await boot({
    limit: 100,
    routes: [
      ['GET', /^\/quote$/, () => ok200({ data: { currency: 'BRL', total_brl: 80, available: true } })],
      ['POST', /^\/orders$/, () => ({ status: 201, json: { data: { number: 'SBX1', sandbox: true, status: 'delivered', proxies: [{ host: '203.0.113.11' }] } }, headers: { 'x-proxybox-sandbox': 'true' } })],
      ['GET', /^\/wallet$/, () => ok200({ data: { balance_brl: 10 } })],
    ],
  });
  let r = await t.call('comprar', { plano: 'isp-br-30d', confirmar: true });
  check('compra com chave de teste: avisa que é simulação', /\[CHAVE DE TESTE\]/.test(r.text) && /nada foi cobrado/i.test(r.text), r.text.slice(0, 250));
  check('compra com chave de teste: NÃO diz "Cobrado R$"', !/Cobrado R\$/.test(r.text));
  r = await t.call('comprar', { plano: 'isp-br-30d', quantidade: 2, confirmar: true });
  r = await t.call('comprar', { plano: 'isp-br-30d', quantidade: 3, confirmar: true });
  check('compras de teste não gastam o limite da sessão (3 compras de R$ 80 a R$ 240 com limite de R$ 100)', t.posts(/^\/orders$/).length === 3 && /\[CHAVE DE TESTE\]/.test(r.text), r.text.slice(0, 200));
  r = await t.call('saldo');
  check('depois de uma escrita de teste, uma leitura normal NÃO é marcada como teste', !/\[CHAVE DE TESTE\]/.test(r.text));
  // chave real: gasta o limite
  const t2 = await boot({ limit: 100, routes: [['GET', /^\/quote$/, () => ok200({ data: { currency: 'BRL', total_brl: 80, available: true } })], ['POST', /^\/orders$/, () => ok200({ data: { number: 'PB1', status: 'delivered' } }, 201)]] });
  await t2.call('comprar', { plano: 'isp-br-30d', confirmar: true });
  const r2 = await t2.call('comprar', { plano: 'isp-br-30d', quantidade: 2, confirmar: true });
  check('chave real: continua gastando o limite (2ª compra de R$ 80 passa de R$ 100)', t2.posts(/^\/orders$/).length === 1 && /limite de gasto/.test(r2.text), r2.text.slice(0, 200));
}

// ───────────────────────── SMS: intervalo de consulta ─────────────────────────
console.log('\n# SMS: intervalo mínimo de 5 segundos');
{
  const t = await boot({ routes: [['GET', /^\/sms-numbers\/77$/, () => ok200({ data: { id: 77, status: 'waiting', code: null }, next_check_after_seconds: 5 })]] });
  const r = await t.call('sms_ver', { numero_id: 77 });
  check('sms_ver antes do intervalo: devolve o estado e diz em quantos segundos olhar de novo', /5 segundos/.test(r.text) && /waiting/.test(r.text), r.text.slice(0, 200));
  const t2 = await boot({ routes: [['GET', /^\/sms-numbers\/77$/, () => ok200({ data: { id: 77, status: 'received', code: '123456' } })]] });
  const r2 = await t2.call('sms_ver', { numero_id: 77 });
  check('sms_ver com o código: mostra o código e nenhum aviso de espera', /123456/.test(r2.text) && !/segundos ou mais/.test(r2.text));
}

// ───────────────────────── instâncias de WhatsApp (conta) ─────────────────────────
console.log('\n# Instâncias de WhatsApp (API de conta)');
{
  let n = 0;
  const created = (c, extra = {}) => ({ data: { id: 31, name: c.body.name ?? null, plan: c.body.plan, sandbox: c.body.plan === 'sandbox', status: 'provisioning', key_last4: 'c9f2', api_key: 'pbwa_SEGREDO_UMA_VEZ', api_key_notice: 'Guarde esta chave agora', ...extra }, order: c.body.plan === 'sandbox' ? undefined : { number: 'PB26W', amount_brl: 39.9, status: 'fulfilled' } });
  const t = await boot({
    limit: 100,
    routes: [
      ['GET', /^\/whatsapp\/instances$/, () => ok200({ data: [{ id: 31, name: 'Loja', status: 'active', plan: 'with_ip' }] })],
      ['GET', /^\/whatsapp\/instances\/31$/, () => ok200({ data: { id: 31, name: 'Loja', status: 'active' } })],
      ['POST', /^\/whatsapp\/instances$/, (c) => ok200(created(c), 201)],
      ['DELETE', /^\/whatsapp\/instances\/31$/, () => ({ status: 200, empty: true })],
      ['POST', /^\/whatsapp\/instances\/31\/rotate-key$/, () => ok200({ data: { id: 31, api_key: 'pbwa_CHAVE_NOVA' } })],
    ],
  });
  let r = await t.call('instancia_whatsapp_listar', { status: 'active' });
  check('listar: GET /whatsapp/instances com status', t.calls.at(-1).path === '/whatsapp/instances' && t.calls.at(-1).query.status === 'active' && /Loja/.test(r.text));
  r = await t.call('instancia_whatsapp_ver', { instancia_id: 31 });
  check('ver: GET /whatsapp/instances/31', t.calls.at(-1).path === '/whatsapp/instances/31');
  // sandbox
  r = await t.call('instancia_whatsapp_criar', { plano: 'sandbox', nome: 'Teste' });
  check('sandbox sem confirmar: não cria e explica', !t.posts(/instances$/).length && /sandbox é grátis/.test(r.text), r.text.slice(0, 200));
  r = await t.call('instancia_whatsapp_criar', { plano: 'sandbox', nome: 'Teste', confirmar: true });
  const ps = t.posts(/instances$/);
  check('sandbox com confirmar: cria sem exigir preço nem limite; chave nos dois lugares', ps.length === 1 && ps[0].body.plan === 'sandbox' && ps[0].key && ps[0].key === ps[0].body.idempotency_key, JSON.stringify(ps[0]));
  check('mostra a chave da instância uma vez e manda guardar e conectar', /pbwa_SEGREDO_UMA_VEZ/.test(r.text) && /Guarde a chave/.test(r.text) && /whatsapp_instance_qr/.test(r.text));
  // pago
  r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'Loja do cliente 8812' });
  check('plano pago sem confirmar: não cria, explica que a API não informa o preço e pede o valor do painel', t.posts(/instances$/).length === 1 && /não informa o preço/.test(r.text) && /preco_maximo_brl/.test(r.text), r.text.slice(0, 250));
  r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'Loja do cliente 8812', confirmar: true });
  check('plano pago com confirmar mas sem preço máximo: não cria', t.posts(/instances$/).length === 1 && /preco_maximo_brl/.test(r.text));
  r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'Loja do cliente 8812', preco_maximo_brl: 150, confirmar: true });
  check('preço máximo maior que o limite de gasto (R$ 150 > R$ 100): não cria', t.posts(/instances$/).length === 1 && /limite de gasto/.test(r.text), r.text.slice(0, 200));
  r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'Loja do cliente 8812', lugar: 'br', preco_maximo_brl: 60, confirmar: true });
  const p2 = t.posts(/instances$/)[1];
  check('plano pago dentro do limite: cria com plan, name e location', p2?.body.plan === 'with_ip' && p2.body.name === 'Loja do cliente 8812' && p2.body.location === 'br', JSON.stringify(p2?.body));
  check('plano pago: Idempotency-Key (cabeçalho) igual a idempotency_key (corpo)', p2.key && p2.key === p2.body.idempotency_key);
  check('plano pago: mostra o valor REALMENTE cobrado (39,90) e a chave da instância', /39,90/.test(r.text) && /pbwa_SEGREDO_UMA_VEZ/.test(r.text), r.text.slice(0, 300));
  r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'Outra', preco_maximo_brl: 60, confirmar: true });
  check('2ª instância paga cabe no que sobrou do limite (cobrado real 39,90; sobram R$ 60,10)', t.posts(/instances$/).length === 3 && /Cobrado R\$ 39,90/.test(r.text) && /60,10|20,20/.test(r.text), r.text.slice(0, 250));
  r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'Mais uma', preco_maximo_brl: 60, confirmar: true });
  check('3ª instância paga: o gasto real acumulado (79,80) deixa só R$ 20,20, então o preço máximo de R$ 60 é recusado', t.posts(/instances$/).length === 3 && /limite de gasto/.test(r.text) && /20,20/.test(r.text), r.text.slice(0, 250));
  r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'Loja do cliente 8812', lugar: 'br', preco_maximo_brl: 60, confirmar: true });
  check('repetir a MESMA criação: reaproveita a chave e avisa que é a mesma instância (sem cobrar de novo)', /mesma/.test(r.text) && t.posts(/instances$/).at(-1).key === p2.key, r.text.slice(0, 200));
  // combinações inválidas
  const antes = t.posts(/instances$/).length;
  r = await t.call('instancia_whatsapp_criar', { plano: 'byoip', nome: 'X', preco_maximo_brl: 20, confirmar: true });
  check('byoip sem proxy_id: não cria', t.posts(/instances$/).length === antes && /proxy_id/.test(r.text));
  r = await t.call('instancia_whatsapp_criar', { plano: 'byoip', nome: 'X', lugar: 'br', proxy_id: 5, preco_maximo_brl: 20, confirmar: true });
  check('lugar fora do plano with_ip: não cria', t.posts(/instances$/).length === antes && /with_ip/.test(r.text));
  r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'X', proxy_id: 5, preco_maximo_brl: 20, confirmar: true });
  check('proxy_id fora do plano byoip: não cria', t.posts(/instances$/).length === antes && /byoip/.test(r.text));
  // cancelar / nova chave
  r = await t.call('instancia_whatsapp_cancelar', { instancia_id: 31 });
  check('cancelar sem confirmar: não cancela e avisa que não devolve o valor', !t.calls.some((c) => c.method === 'DELETE') && /NÃO devolve/.test(r.text));
  r = await t.call('instancia_whatsapp_cancelar', { instancia_id: 31, confirmar: true });
  check('cancelar com confirmar: DELETE; resposta vazia (2xx) conta como sucesso', t.calls.some((c) => c.method === 'DELETE' && c.path === '/whatsapp/instances/31') && !r.error, r.text);
  r = await t.call('instancia_whatsapp_nova_chave', { instancia_id: 31 });
  check('nova chave sem confirmar: nada é trocado', !t.posts(/rotate-key$/).length && /deixa de valer/.test(r.text));
  r = await t.call('instancia_whatsapp_nova_chave', { instancia_id: 31, confirmar: true });
  check('nova chave com confirmar: POST e mostra a chave nova uma vez', t.posts(/rotate-key$/).length === 1 && /pbwa_CHAVE_NOVA/.test(r.text) && /aparece só nesta resposta/.test(r.text));
}
{
  // erros da criação
  const mk = (status, json) => boot({ limit: 100, routes: [['POST', /^\/whatsapp\/instances$/, () => ok200(json, status)]] });
  let t = await mk(402, { error: 'insufficient_balance', message: 'Saldo insuficiente.', amount_brl: 39.9, balance_brl: 5, missing_brl: 34.9 });
  let r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'X', preco_maximo_brl: 60, confirmar: true });
  check('402: não repete, diz quanto falta e NÃO soma ao gasto', t.posts(/instances$/).length === 1 && r.error && /34,90/.test(r.text) && /Saldo insuficiente/.test(r.text));
  t = await mk(422, { error: 'instance_limit', message: 'Limite de 10 instâncias por conta.' });
  r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'X', preco_maximo_brl: 60, confirmar: true });
  check('422 instance_limit: repassa o motivo, sem repetir', t.posts(/instances$/).length === 1 && r.error && /instance_limit/.test(r.text) && /10 instâncias/.test(r.text));
  t = await mk(404, { error: 'not_available', message: 'Recurso não liberado para esta conta.' });
  r = await t.call('instancia_whatsapp_criar', { plano: 'sandbox', nome: 'X', confirmar: true });
  check('404 not_available: repassa', r.error && /not_available/.test(r.text));
  t = await mk(503, { error: 'purchase_disabled', message: 'A compra pela API está pausada.' });
  r = await t.call('instancia_whatsapp_criar', { plano: 'sandbox', nome: 'X', confirmar: true });
  check('503 purchase_disabled: repete até 2 vezes com a mesma chave (erro de servidor) e depois repassa', t.posts(/instances$/).length === 3 && new Set(t.posts(/instances$/).map((x) => x.key)).size === 1 && r.error && /purchase_disabled/.test(r.text));
  t = await mk(409, { error: 'request_in_progress', message: 'Já há uma criação em andamento.' });
  r = await t.call('instancia_whatsapp_criar', { plano: 'sandbox', nome: 'X', confirmar: true });
  check('409 request_in_progress: NÃO repete sozinho (4xx) e repassa', t.posts(/instances$/).length === 1 && r.error && /request_in_progress/.test(r.text));
  // preço cobrado acima do máximo informado
  t = await boot({ limit: 100, routes: [['POST', /^\/whatsapp\/instances$/, (c) => ok200({ data: { id: 40, plan: 'with_ip', api_key: 'pbwa_X' }, order: { amount_brl: 80, number: 'PB' } }, 201)]] });
  r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'X', preco_maximo_brl: 60, confirmar: true });
  check('cobrado acima do preço máximo informado: avisa em letras de alerta', /ATENÇÃO/.test(r.text) && /80,00/.test(r.text) && /60,00/.test(r.text), r.text.slice(0, 300));
  // instância criada com chave de teste da conta
  t = await boot({ limit: 100, routes: [['POST', /^\/whatsapp\/instances$/, () => ({ status: 201, json: { data: { id: 1, sandbox: true, plan: 'with_ip', api_key: 'pbwa_FICTICIA' } }, headers: { 'x-proxybox-sandbox': 'true' } })]] });
  r = await t.call('instancia_whatsapp_criar', { plano: 'with_ip', nome: 'X', preco_maximo_brl: 60, confirmar: true });
  check('chave de teste da conta: avisa que é simulação, mantém o aviso da chave e não gasta o limite', /\[CHAVE DE TESTE\]/.test(r.text) && /Guarde a chave/.test(r.text) && !/Cobrado R\$/.test(r.text), r.text.slice(0, 300));
}

// ───────────────────────── 429 e retry_after nas ferramentas novas ─────────────────────────
console.log('\n# Erros comuns nas ferramentas novas');
{
  const t = await boot({ routes: [['GET', /^\/wallet\/transactions$/, () => ({ status: 429, json: { error: 'rate_limited', retry_after: 22 }, headers: { 'retry-after': '22' } })]] });
  const r = await t.call('extrato_carteira', {});
  check('429 rate_limited: diz quanto esperar', r.error && /22 segundos/.test(r.text));
  const t2 = await boot({ routes: [['PATCH', /^\/proxies\/5$/, () => ok200({ error: 'forbidden', message: 'read' }, 403)]] });
  const r2 = await t2.call('renomear_proxy', { proxy_id: 5, nome: 'a' });
  check('403 forbidden (chave só de leitura) em escrita: orienta', r2.error && /só de leitura/.test(r2.text));
}

// ───────────────────────── textos e nomes de terceiros ─────────────────────────
console.log('\n# Textos e nomes de terceiros');
{
  const t = await boot({ limit: 1 });
  const tools = (await t.client.listTools()).tools;
  const nomes = NOMES;
  const all = tools.map((x) => x.name + ' ' + x.description + ' ' + JSON.stringify(x.inputSchema)).join('\n');
  check('nenhuma descrição ou parâmetro cita nome de terceiros', !nomes.test(all), all.match(nomes)?.[0]);
  check('toda ferramenta tem descrição', tools.every((x) => x.description && x.description.length > 20));
  const nomesOk = new Set(tools.map((x) => x.name));
  check('nomes de ferramenta sem repetição', nomesOk.size === tools.length);
  const files = ['dist/api.js', 'dist/formats.js', 'dist/i18n.js', 'dist/index.js', 'dist/server.js', 'dist/tools.js', 'dist/virtual-numbers.js', 'dist/sms.js', 'dist/whatsapp-conta.js', 'README.md', 'CHANGELOG.md'];
  const hit = files.filter((f) => fs.existsSync(path.join(ROOT, f)) && nomes.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  check('varredura dos arquivos do pacote: nenhum nome de terceiros', hit.length === 0, hit.join(','));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  check('versão do package.json igual à do servidor', /^0\.\d+\.\d+$/.test(pkg.version) && (await import('../dist/server.js')).VERSION === pkg.version);
}

console.log(`\n${passed} verificações ok, ${failed.length} falha(s).`);
if (failed.length) {
  console.log('Falhas:\n - ' + failed.join('\n - '));
  process.exit(1);
}
console.log('TUDO OK');
