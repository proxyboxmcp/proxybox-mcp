/**
 * Teste da 0.6.0 sem rede: Número Virtual (planos, filtros, cancelar, referência, avisos, webhook), SMS avulso,
 * carteira, chave de repetição e erros novos. A API é um servidor falso em memória (fetchImpl); nenhuma chave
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

const PLANS = [
  { code: 'br-whatsapp-30d', days: 30, price_brl: 49.9, label: '30 dias', available: true, stock_for_ddd: 5 },
  { code: 'br-whatsapp-90d', days: 90, price_brl: 129.9, label: '90 dias', available: true, stock_for_ddd: 5 },
  { code: 'br-whatsapp-360d', days: 360, price_brl: 399, label: '360 dias', available: true, stock_for_ddd: 0 },
  { code: 'br-whatsapp-720d', days: 720, price_brl: 699, label: '720 dias', available: false, stock_for_ddd: 0 },
];
const catalogJson = (extra = {}) => ({ data: { plans: PLANS, ddd: null, max_quantity: 10, verification_required: false, ...extra } });
const number = (o = {}) => ({ id: 41, phone_number: '+5511998765432', status: 'active', plan_code: 'br-whatsapp-30d', expires_at: '2026-12-30T10:00:00+00:00', can_renew: true, can_cancel: true, can_swap: false, auto_renew: false, codes: [], ...o });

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
  const novas = [
    'numero_virtual_cancelar', 'numero_virtual_referencia', 'numero_virtual_aviso_email', 'numero_virtual_webhook_ver', 'numero_virtual_webhook_salvar',
    'numero_virtual_webhook_testar', 'numero_virtual_webhook_apagar', 'numero_virtual_webhook_novo_segredo', 'numero_virtual_webhook_entregas', 'numero_virtual_webhook_reenviar',
    'sms_servicos', 'sms_paises', 'sms_faixas', 'sms_comprar', 'sms_ver', 'sms_cancelar', 'ver_deposito', 'carteira_renovacao_automatica',
  ];
  check('as 18 ferramentas novas existem (.com.br, chave de escrita)', novas.every((n) => t.tools.includes(n)), novas.filter((n) => !t.tools.includes(n)).join(','));
  check('as antigas continuam', ['catalogo', 'comprar', 'renovar_proxy', 'numero_virtual_comprar', 'numero_virtual_renovar', 'numero_virtual_trocar', 'gerar_pix'].every((n) => t.tools.includes(n)));
  const ro = await boot({ write: false });
  const writeNames = ['numero_virtual_comprar', 'numero_virtual_cancelar', 'numero_virtual_webhook_salvar', 'sms_comprar', 'sms_cancelar', 'carteira_renovacao_automatica', 'gerar_pix'];
  check('chave só de leitura esconde as de escrita', writeNames.every((n) => !ro.tools.includes(n)));
  check('chave só de leitura mantém as de consulta', ['numero_virtual_webhook_ver', 'numero_virtual_webhook_entregas', 'sms_servicos', 'sms_paises', 'sms_faixas', 'sms_ver', 'ver_deposito'].every((n) => ro.tools.includes(n)));
  const es = await boot({ site: 'es' });
  check('.es tem o Número Virtual (sem webhook nem aviso por e-mail), mas não tem SMS avulso nem ver_deposito', es.tools.includes('numero_virtual_comprar') && !es.tools.some((n) => n.startsWith('numero_virtual_webhook') || n === 'numero_virtual_aviso_email' || n.startsWith('sms_') || n === 'ver_deposito'), es.tools.filter((n) => n.startsWith('numero_virtual') || n.startsWith('sms_')).join(','));
  check('.es tem a carteira (só para desligar a renovação)', es.tools.includes('carteira_renovacao_automatica'));
}

// ───────────────────────── listar_proxies / listar_pedidos / comprar ─────────────────────────
console.log('\n# Proxies: status, compra com campos novos');
{
  const t = await boot({
    limit: 500,
    routes: [
      ['GET', /^\/proxies$/, () => ok200({ data: [], meta: {} })],
      ['GET', /^\/quote$/, () => ok200({ data: { currency: 'BRL', total_brl: 100, available: true } })],
      ['POST', /^\/orders$/, () => ok200({ data: { number: 'PB1', status: 'delivered', proxies: [] } }, 201)],
    ],
  });
  const tools = (await t.client.listTools()).tools;
  const lp = tools.find((x) => x.name === 'listar_proxies');
  const en = lp.inputSchema.properties.status.enum;
  check('listar_proxies: enum com provisioning, replaced e error', ['active', 'provisioning', 'expired', 'canceled', 'replaced', 'error'].every((v) => en.includes(v)), JSON.stringify(en));
  check('listar_proxies: enum sem "suspended"', !en.includes('suspended'));
  await t.call('listar_proxies', { status: 'replaced' });
  check('listar_proxies: filtro vai na consulta', t.calls.at(-1).query.status === 'replaced', JSON.stringify(t.calls.at(-1)));
  const r = await t.call('comprar', { plano: 'isp-br-30d', quantidade: 2, dispositivos_extra: 3, regiao: 'sp', finalidade: 'proxy-instagram', confirmar: true });
  const q = t.calls.find((c) => c.path === '/quote');
  const o = t.posts(/^\/orders$/)[0];
  check('comprar: a cotação inclui dispositivos_extra', q.query.dispositivos_extra === '3', JSON.stringify(q.query));
  check('comprar: corpo com extra_devices, region e purpose', o?.body.extra_devices === 3 && o.body.region === 'sp' && o.body.purpose === 'proxy-instagram', JSON.stringify(o?.body));
  check('comprar: Idempotency-Key (cabeçalho) igual a idempotency_key (corpo)', o?.key && o.key === o.body.idempotency_key, JSON.stringify(o));
  const ped = tools.find((x) => x.name === 'listar_pedidos');
  check('listar_pedidos documenta os status reais', /delivered/.test(ped.description) && /processing/.test(ped.description) && /awaiting_payment/.test(ped.description));
}

// ───────────────────────── Número Virtual: comprar ─────────────────────────
console.log('\n# Número Virtual: comprar');
{
  const t = await boot({
    limit: 1000,
    routes: [
      ['GET', /^\/virtual-numbers\/catalog$/, () => ok200(catalogJson())],
      ['POST', /^\/virtual-numbers$/, (c) => ok200({ data: [number()], meta: { requested: c.body.quantity, delivered: c.body.quantity, stopped_reason: null, charged_brl: 99.8, wallet_balance_brl: 120.5 } }, 201)],
    ],
  });
  let r = await t.call('numero_virtual_comprar', { ddd: '11', confirmar: true });
  check('sem plano: lista as opções e pergunta, sem cobrar', t.posts(/virtual-numbers$/).length === 0 && /Escolha o plano/.test(r.text) && /br-whatsapp-720d/.test(r.text), r.text.slice(0, 200));
  r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-30d', ddd: '11', quantidade: 2 });
  check('sem confirmar: só cota, sem cobrar', t.posts(/virtual-numbers$/).length === 0 && /Nada foi cobrado/.test(r.text) && /99,80/.test(r.text), r.text.slice(0, 200));
  r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-30d', ddd: '11', quantidade: 2, referencia: 'cliente-8812', avisar_codigo_por_email: true, confirmar: true });
  const p = t.posts(/virtual-numbers$/)[0];
  check('compra: plan_code, ddd, quantity, label e notify_codes no corpo', p?.body.plan_code === 'br-whatsapp-30d' && p.body.ddd === '11' && p.body.quantity === 2 && p.body.label === 'cliente-8812' && p.body.notify_codes === true, JSON.stringify(p?.body));
  check('compra: Idempotency-Key (cabeçalho) igual a idempotency_key (corpo)', p?.key && p.key === p.body.idempotency_key && p.key.length >= 8, JSON.stringify(p));
  check('compra: mostra cobrado e saldo da carteira', /99,80/.test(r.text) && /120,50/.test(r.text), r.text.slice(0, 300));
  const again = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-30d', ddd: '11', quantidade: 2, referencia: 'cliente-8812', avisar_codigo_por_email: true, confirmar: true });
  check('repetir a mesma compra reaproveita a chave e avisa que é o mesmo pedido', t.posts(/virtual-numbers$/)[1]?.key === p.key && /mesmo pedido/.test(again.text), again.text.slice(0, 200));
  r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-360d', ddd: '11', confirmar: true });
  check('DDD sem estoque no plano: não compra', t.posts(/virtual-numbers$/).length === 2 && /Não há número disponível/.test(r.text), r.text.slice(0, 200));
  r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-720d', confirmar: true });
  check('plano indisponível: não compra', t.posts(/virtual-numbers$/).length === 2 && /Não há número disponível/.test(r.text));
  r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-30d', quantidade: 11, confirmar: true });
  check('quantidade acima de max_quantity: não compra', t.posts(/virtual-numbers$/).length === 2 && /no máximo 10/.test(r.text), r.text.slice(0, 200));
}
{
  // limite de gasto
  const t = await boot({ limit: 60, routes: [['GET', /catalog$/, () => ok200(catalogJson())]] });
  const r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-90d', confirmar: true });
  check('acima do limite de gasto: recusa sem chamar a compra', t.posts(/virtual-numbers$/).length === 0 && /limite de gasto/.test(r.text), r.text.slice(0, 200));
}
{
  // compra que parou no meio
  const t = await boot({
    limit: 1000,
    routes: [
      ['GET', /catalog$/, () => ok200(catalogJson())],
      ['POST', /^\/virtual-numbers$/, () => ok200({ data: [number()], meta: { requested: 3, delivered: 1, stopped_reason: 'unavailable', charged_brl: 49.9, wallet_balance_brl: 10 } }, 201)],
    ],
  });
  const r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-30d', quantidade: 3, confirmar: true });
  check('compra parcial: explica que parou no meio, quantos vieram e o que foi cobrado', /parou no meio/.test(r.text) && /pediu 3/.test(r.text) && /entregues 1/.test(r.text) && /49,90/.test(r.text), r.text.slice(0, 300));
}
{
  // verificação exigida
  const t = await boot({ limit: 1000, routes: [['GET', /catalog$/, () => ok200(catalogJson({ verification_required: true }))]] });
  const r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-30d', confirmar: true });
  check('conta sem verificação: não compra e orienta', t.posts(/virtual-numbers$/).length === 0 && /verificada/.test(r.text));
}

// ───────────────────────── repetição por erro de rede, 5xx e 4xx ─────────────────────────
console.log('\n# Repetição automática (mesma chave)');
{
  let n = 0;
  const t = await boot({
    limit: 1000,
    routes: [
      ['GET', /catalog$/, () => ok200(catalogJson())],
      ['POST', /^\/virtual-numbers$/, () => (++n === 1 ? new Error('ECONNRESET') : ok200({ data: [number()], meta: { requested: 1, delivered: 1, charged_brl: 49.9, wallet_balance_brl: 50 } }, 201))],
    ],
  });
  const r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-30d', confirmar: true });
  const ps = t.posts(/virtual-numbers$/);
  check('erro de rede: repete a compra uma vez, com a MESMA chave (cabeçalho e corpo)', ps.length === 2 && ps[0].key === ps[1].key && ps[0].key === ps[0].body.idempotency_key && ps[1].key === ps[1].body.idempotency_key, JSON.stringify(ps.map((x) => x.key)));
  check('erro de rede: o usuário recebe o resultado e é cobrado uma vez só', !r.error && /49,90/.test(r.text), r.text.slice(0, 200));
}
{
  let n = 0;
  const t = await boot({
    limit: 1000,
    routes: [
      ['GET', /catalog$/, () => ok200(catalogJson())],
      ['POST', /^\/virtual-numbers$/, () => (++n <= 2 ? ok200({ error: 'server_error', message: 'x' }, 503) : ok200({ data: [number()], meta: { requested: 1, delivered: 1, charged_brl: 49.9 } }, 201))],
    ],
  });
  const r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-30d', confirmar: true });
  const ps = t.posts(/virtual-numbers$/);
  check('5xx: repete até 2 vezes, sempre com a mesma chave', ps.length === 3 && new Set(ps.map((x) => x.key)).size === 1 && !r.error, JSON.stringify(ps.map((x) => x.key)));
  check('5xx: espera entre as tentativas', t.sleeps.length === 2, JSON.stringify(t.sleeps));
}
{
  const t = await boot({
    limit: 1000,
    routes: [
      ['GET', /catalog$/, () => ok200(catalogJson())],
      ['POST', /^\/virtual-numbers$/, () => ok200({ error: 'validation_error', message: 'label: máximo de 40 letras' }, 422)],
    ],
  });
  const r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-30d', confirmar: true });
  check('422: NÃO repete sozinho e mostra a mensagem da API', t.posts(/virtual-numbers$/).length === 1 && r.error && /validation_error/.test(r.text) && /40 letras/.test(r.text), r.text.slice(0, 200));
}
{
  const t = await boot({
    limit: 1000,
    routes: [
      ['GET', /catalog$/, () => ok200(catalogJson())],
      ['POST', /^\/virtual-numbers$/, () => ok200({ error: 'insufficient_balance', message: 'Saldo insuficiente.', missing_brl: 20.1 }, 402)],
    ],
  });
  const r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-30d', confirmar: true });
  check('402 saldo: NÃO repete e diz quanto falta', t.posts(/virtual-numbers$/).length === 1 && r.error && /Saldo insuficiente/.test(r.text) && /20,10/.test(r.text) && /gerar_pix/.test(r.text), r.text.slice(0, 250));
}
{
  const t = await boot({
    limit: 1000,
    routes: [
      ['GET', /catalog$/, () => ok200(catalogJson())],
      ['POST', /^\/virtual-numbers$/, () => ok200({ error: 'rate_limited', message: 'Muitas chamadas.', retry_after: 30 }, 429)],
    ],
  });
  const r = await t.call('numero_virtual_comprar', { plano: 'br-whatsapp-30d', confirmar: true });
  check('429 rate_limited: NÃO repete e diz quanto esperar (retry_after do corpo)', t.posts(/virtual-numbers$/).length === 1 && r.error && /30 segundos/.test(r.text), r.text.slice(0, 200));
}

// ───────────────────────── erros novos das chaves ─────────────────────────
console.log('\n# Erros das chaves (validade, IP, produto, teto diário)');
{
  const cenarios = [
    ['401 key_expired', 401, { error: 'key_expired', message: 'Chave vencida em 01/12.' }, /Chave vencida em 01\/12\./, /API Keys/],
    ['403 ip_not_allowed', 403, { error: 'ip_not_allowed', message: 'IP 1.2.3.4 fora da lista.' }, /IP 1\.2\.3\.4 fora da lista\./, /API Keys/],
    ['403 product_not_allowed', 403, { error: 'product_not_allowed', message: 'Produto não liberado.' }, /Produto não liberado\./, /API Keys/],
    ['429 daily_limit_reached', 429, { error: 'daily_limit_reached', message: 'Teto do dia atingido.' }, /Teto do dia atingido\./, /meia-noite/],
    ['403 forbidden (chave só de leitura)', 403, { error: 'forbidden', message: 'read' }, /só de leitura/, /api-keys/],
  ];
  for (const [nome, status, json, re1, re2] of cenarios) {
    const t = await boot({ routes: [['GET', /^\/wallet$/, () => ({ status, json })]] });
    const r = await t.call('saldo');
    check(nome + ': repassa a mensagem e orienta', r.error && re1.test(r.text) && re2.test(r.text), r.text.slice(0, 250));
  }
  const t = await boot({ routes: [['GET', /^\/wallet$/, () => ({ status: 429, json: { error: 'rate_limited', retry_after: 17 }, headers: { 'retry-after': '17' } })]] });
  const r = await t.call('saldo');
  check('429 rate_limited em leitura: diz quanto esperar', r.error && /17 segundos/.test(r.text), r.text);
}

// ───────────────────────── Número Virtual: listar, ver ─────────────────────────
console.log('\n# Número Virtual: listar com filtros');
{
  const t = await boot({ routes: [['GET', /^\/virtual-numbers$/, () => ok200({ data: [number()], meta: { current_page: 1 } })]] });
  await t.call('numero_virtual_listar', { status: 'active', plano: 'br-whatsapp-90d', referencia: 'cliente-1', telefone: '+5511998765432', vence_antes: '2026-12-31', vence_depois: '2026-12-01', por_pagina: 50, pagina: 2 });
  const q = t.calls.at(-1).query;
  check('filtros vão para a API com os nomes dela', q.status === 'active' && q.plan_code === 'br-whatsapp-90d' && q.label === 'cliente-1' && q.phone === '+5511998765432' && q.expires_before === '2026-12-31' && q.expires_after === '2026-12-01' && q.per_page === '50' && q.page === '2', JSON.stringify(q));
  await t.call('numero_virtual_listar', {});
  check('sem filtro: 100 por página como antes', t.calls.at(-1).query.per_page === '100' && Object.keys(t.calls.at(-1).query).length === 1, JSON.stringify(t.calls.at(-1).query));
  const antes = t.calls.length;
  const bad = await t.call('numero_virtual_listar', { status: 'suspended' }).catch((e) => ({ error: true, text: String(e) }));
  check('status inválido é recusado antes de chamar a API', bad.error === true && t.calls.length === antes, bad.text?.slice(0, 120));
}

// ───────────────────────── Número Virtual: renovar ─────────────────────────
console.log('\n# Número Virtual: renovar');
{
  let n = 0;
  const t = await boot({
    limit: 1000,
    routes: [
      ['GET', /^\/virtual-numbers\/41$/, () => ok200({ data: number() })],
      ['GET', /catalog$/, () => ok200(catalogJson())],
      ['POST', /^\/virtual-numbers\/41\/renew$/, () => (++n === 1 ? new Error('ECONNRESET') : ok200({ data: number({ expires_at: '2027-03-30T10:00:00+00:00' }), meta: { wallet_balance_brl: 70 } }))],
    ],
  });
  let r = await t.call('numero_virtual_renovar', { numero_id: 41, plano: 'br-whatsapp-90d' });
  check('sem confirmar: só cota o plano escolhido (129,90) e não cobra', t.posts(/renew$/).length === 0 && /129,90/.test(r.text), r.text.slice(0, 200));
  r = await t.call('numero_virtual_renovar', { numero_id: 41, plano: 'br-whatsapp-90d', confirmar: true });
  const ps = t.posts(/renew$/);
  check('renovar: erro de rede repete com a mesma chave; cabeçalho e corpo iguais', ps.length === 2 && ps[0].key === ps[1].key && ps[0].key === ps[0].body.idempotency_key && ps[1].key === ps[1].body.idempotency_key, JSON.stringify(ps));
  check('renovar: plan_code vai no corpo e o cobrado é o do plano escolhido', ps[0].body.plan_code === 'br-whatsapp-90d' && /129,90/.test(r.text) && /70,00/.test(r.text), r.text.slice(0, 200));
  r = await t.call('numero_virtual_renovar', { numero_id: 41, plano: 'br-whatsapp-90d', confirmar: true });
  check('repetir a renovação não cobra de novo', t.posts(/renew$/).length === 2 && /mesmo pedido/.test(r.text) || /nada foi cobrado de novo/i.test(r.text), r.text.slice(0, 200));
  const t2 = await boot({ limit: 1000, routes: [
    ['GET', /^\/virtual-numbers\/41$/, () => ok200({ data: number() })],
    ['GET', /catalog$/, () => ok200(catalogJson())],
    ['POST', /renew$/, () => ok200({ data: number() })],
  ] });
  await t2.call('numero_virtual_renovar', { numero_id: 41, confirmar: true });
  const p2 = t2.posts(/renew$/)[0];
  check('sem plano: renova pelo plano do número, sem plan_code no corpo, chave nos dois lugares', p2 && !('plan_code' in p2.body) && p2.key === p2.body.idempotency_key, JSON.stringify(p2));
  const t3 = await boot({ limit: 1000, routes: [
    ['GET', /^\/virtual-numbers\/41$/, () => ok200({ data: number({ can_renew: false }) })],
  ] });
  const r3 = await t3.call('numero_virtual_renovar', { numero_id: 41, confirmar: true });
  check('número que não renova: não chama a API de renovar', t3.posts(/renew$/).length === 0 && /não pode ser renovado/.test(r3.text));
  const t4 = await boot({ limit: 1000, routes: [
    ['GET', /^\/virtual-numbers\/41$/, () => ok200({ data: number() })],
    ['GET', /catalog$/, () => ok200(catalogJson())],
    ['POST', /renew$/, () => ok200({ error: 'insufficient_balance', message: 'Saldo insuficiente.', missing_brl: 5 }, 402)],
  ] });
  const r4 = await t4.call('numero_virtual_renovar', { numero_id: 41, confirmar: true });
  check('renovar 402: não repete e explica', t4.posts(/renew$/).length === 1 && r4.error && /Saldo insuficiente/.test(r4.text));
}

// ───────────────────────── Número Virtual: cancelar, referência, aviso por e-mail ─────────────────────────
console.log('\n# Número Virtual: cancelar, referência, aviso por e-mail');
{
  let can = true;
  const t = await boot({
    limit: 1000,
    routes: [
      ['GET', /^\/virtual-numbers\/41$/, () => ok200({ data: number({ can_cancel: can }) })],
      ['POST', /cancel$/, () => ok200({ data: { id: 41, status: 'cancelled', can_cancel: false }, meta: { refunded_brl: 49.9, wallet_balance_brl: 170.4 } })],
      ['POST', /label$/, (c) => ok200({ data: { id: 41, label: c.body.label, status: 'active' } })],
      ['POST', /notify-codes$/, (c) => ok200({ data: { id: 41, notify_codes: c.body.on } })],
    ],
  });
  let r = await t.call('numero_virtual_cancelar', { numero_id: 41 });
  check('cancelar sem confirmar: não cancela e explica a devolução', t.posts(/cancel$/).length === 0 && /devolve o valor/.test(r.text), r.text.slice(0, 200));
  r = await t.call('numero_virtual_cancelar', { numero_id: 41, confirmar: true });
  check('cancelar com confirmar: POST e mostra o valor devolvido e o saldo', t.posts(/cancel$/).length === 1 && /49,90/.test(r.text) && /170,40/.test(r.text), r.text.slice(0, 250));
  can = false;
  r = await t.call('numero_virtual_cancelar', { numero_id: 41, confirmar: true });
  check('can_cancel=false: não chama o cancelamento e explica', t.posts(/cancel$/).length === 1 && /não pode ser cancelado/.test(r.text), r.text.slice(0, 200));
  r = await t.call('numero_virtual_referencia', { numero_id: 41, referencia: 'cliente-8812' });
  check('referência: POST /label com label', t.calls.at(-1).path === '/virtual-numbers/41/label' && t.calls.at(-1).body.label === 'cliente-8812', JSON.stringify(t.calls.at(-1)));
  await t.call('numero_virtual_referencia', { numero_id: 41 });
  check('referência vazia apaga (label null)', t.calls.at(-1).body.label === null, JSON.stringify(t.calls.at(-1).body));
  const longo = await t.call('numero_virtual_referencia', { numero_id: 41, referencia: 'x'.repeat(41) }).catch((e) => ({ error: true, text: String(e) }));
  check('referência com mais de 40 letras é recusada antes da API', longo.error === true && !t.calls.some((c) => c.body?.label === 'x'.repeat(41)));
  await t.call('numero_virtual_aviso_email', { numero_id: 41, ligar: true });
  check('aviso por e-mail: POST /notify-codes com on', t.calls.at(-1).path === '/virtual-numbers/41/notify-codes' && t.calls.at(-1).body.on === true, JSON.stringify(t.calls.at(-1)));
  // cancelar fora da janela (422)
  const t2 = await boot({ limit: 1000, routes: [
    ['GET', /^\/virtual-numbers\/41$/, () => ok200({ data: number() })],
    ['POST', /cancel$/, () => ok200({ error: 'not_possible', message: 'Já recebeu código.' }, 422)],
  ] });
  const r2 = await t2.call('numero_virtual_cancelar', { numero_id: 41, confirmar: true });
  check('cancelar 422: mostra o motivo da API, sem repetir', t2.posts(/cancel$/).length === 1 && r2.error && /Já recebeu código/.test(r2.text));
}

// ───────────────────────── Número Virtual: webhook ─────────────────────────
console.log('\n# Número Virtual: webhook');
{
  let saved = null;
  const t = await boot({
    limit: 1000,
    routes: [
      ['GET', /^\/virtual-numbers\/webhook$/, () => ok200({ data: saved })],
      ['PUT', /^\/virtual-numbers\/webhook$/, (c) => { saved = { url: c.body.url, is_active: true }; return ok200({ data: { ...saved, secret: 'whsec_TESTE123' } }); }],
      ['DELETE', /^\/virtual-numbers\/webhook$/, () => { saved = null; return { status: 200, json: undefined, empty: true }; }],
      ['POST', /^\/virtual-numbers\/webhook\/test$/, () => ok200({ error: 'delivery_failed', message: 'Seu endereço não respondeu.', data: { delivered: false, http_status: 500, error: 'HTTP 500' } }, 422)],
      ['POST', /^\/virtual-numbers\/webhook\/rotate-secret$/, () => ok200({ data: { secret: 'whsec_NOVO456' } })],
      ['GET', /^\/virtual-numbers\/webhook\/deliveries$/, () => ok200({ data: [{ id: 'evt_k3m9x2q7v1b8n4c6d5f0g2h3j4', status: 'failed' }] })],
      ['POST', /^\/virtual-numbers\/webhook\/deliveries\/evt_[A-Za-z0-9]+\/retry$/, () => ok200({ data: { id: 'evt_k3m9x2q7v1b8n4c6d5f0g2h3j4', status: 'delivered' } })],
    ],
  });
  let r = await t.call('numero_virtual_webhook_ver');
  check('ver sem aviso configurado: diz que não há', /Nenhum aviso/.test(r.text), r.text.slice(0, 200));
  r = await t.call('numero_virtual_webhook_salvar', { endereco: 'http://exemplo.com/aviso' }).catch((e) => ({ error: true, text: String(e) }));
  check('salvar: endereço http (sem https) é recusado antes da API', r.error === true && !t.calls.some((c) => c.method === 'PUT'));
  r = await t.call('numero_virtual_webhook_salvar', { endereco: 'https://exemplo.com/aviso' });
  check('salvar: PUT com url e aviso para guardar o segredo', t.calls.at(-1).method === 'PUT' && t.calls.at(-1).body.url === 'https://exemplo.com/aviso' && /whsec_TESTE123/.test(r.text) && /Guarde o segredo/.test(r.text), r.text.slice(0, 300));
  r = await t.call('numero_virtual_webhook_ver');
  check('ver: mostra o endereço', /exemplo\.com\/aviso/.test(r.text));
  r = await t.call('numero_virtual_webhook_testar');
  check('testar com falha (422): mostra o resultado do teste, não quebra', !r.error && /não respondeu/.test(r.text) && /delivered/.test(r.text), r.text.slice(0, 250));
  r = await t.call('numero_virtual_webhook_novo_segredo');
  check('novo segredo sem confirmar: nada é girado', !t.calls.some((c) => /rotate-secret/.test(c.path)) && /Nada foi feito/.test(r.text), r.text.slice(0, 200));
  r = await t.call('numero_virtual_webhook_novo_segredo', { confirmar: true });
  check('novo segredo com confirmar: POST e mostra o segredo uma vez', t.calls.at(-1).path.endsWith('/rotate-secret') && /whsec_NOVO456/.test(r.text) && /Guarde o segredo/.test(r.text));
  r = await t.call('numero_virtual_webhook_entregas', { status: 'failed', evento: 'code.received', por_pagina: 20 });
  check('entregas: filtros status, event e per_page', JSON.stringify(t.calls.at(-1).query) === JSON.stringify({ status: 'failed', event: 'code.received', per_page: '20' }), JSON.stringify(t.calls.at(-1).query));
  r = await t.call('numero_virtual_webhook_reenviar', { evento_id: 'evt_k3m9x2q7v1b8n4c6d5f0g2h3j4' });
  check('reenviar: POST na entrega certa', t.calls.at(-1).method === 'POST' && t.calls.at(-1).path === '/virtual-numbers/webhook/deliveries/evt_k3m9x2q7v1b8n4c6d5f0g2h3j4/retry');
  const bad = await t.call('numero_virtual_webhook_reenviar', { evento_id: '../../proxies/1' }).catch((e) => ({ error: true, text: String(e) }));
  check('reenviar: id fora do formato evt_… é recusado antes da API', bad.error === true);
  r = await t.call('numero_virtual_webhook_apagar');
  check('apagar sem confirmar: nada é apagado', !t.calls.some((c) => c.method === 'DELETE') && /Nada foi feito/.test(r.text));
  r = await t.call('numero_virtual_webhook_apagar', { confirmar: true });
  check('apagar com confirmar: DELETE', t.calls.some((c) => c.method === 'DELETE' && c.path === '/virtual-numbers/webhook'));
  check('apagar com resposta vazia (2xx) conta como sucesso', !r.error, r.text);
  // erro de validação na API
  const t2 = await boot({ routes: [['PUT', /webhook$/, () => ok200({ error: 'invalid_url', message: 'Endereço inválido.' }, 422)]] });
  const r2 = await t2.call('numero_virtual_webhook_salvar', { endereco: 'https://localhost/x' });
  check('salvar 422 invalid_url: repassa a mensagem', r2.error && /invalid_url/.test(r2.text) && /Endereço inválido/.test(r2.text));
}

// ───────────────────────── SMS avulso ─────────────────────────
console.log('\n# SMS avulso');
{
  let buys = 0;
  const t = await boot({
    limit: 100,
    routes: [
      ['GET', /^\/sms-services$/, () => ok200({ data: [{ service: 'whatsapp', name: 'WhatsApp', price_brl: 8.2, ddd_available: true, price_with_ddd_brl: 11.5 }], ddds: ['11'] })],
      ['GET', /^\/sms-countries$/, () => ok200({ data: [{ id: 73, name: 'Brasil', iso: 'BR', dial: '55' }], default: 73 })],
      ['GET', /^\/sms-services\/whatsapp\/tiers$/, () => ok200({ data: { country: 187, service: 'whatsapp', tiers: [{ tier: '1.0000', label: 'cheapest', price_brl: 9, available: 10 }, { tier: '1.3500', label: null, price_brl: 12.1, available: 5 }, { tier: '5.0000', label: 'premium', price_brl: 44.6, available: 0 }] } })],
      ['POST', /^\/sms-numbers$/, (c) => ok200({ data: { id: 900 + ++buys, service: c.body.service, phone_number: '+5511999990000', status: 'waiting', code: null, price_brl: c.body.max_price_brl, expires_at: 'x' }, idempotent_replay: false }, 201)],
      ['GET', /^\/sms-numbers\/\d+$/, () => ok200({ data: { id: 901, status: 'received', code: '739394' } })],
      ['POST', /^\/sms-numbers\/\d+\/cancel$/, () => ok200({ data: { id: 901, status: 'cancelled' } })],
    ],
  });
  let r = await t.call('sms_servicos');
  check('serviços: GET /sms-services', t.calls.at(-1).path === '/sms-services' && /whatsapp/.test(r.text));
  await t.call('sms_servicos', { pais: 187, linha: 2 });
  check('serviços com país e linha', t.calls.at(-1).query.country === '187' && t.calls.at(-1).query.line === '2', JSON.stringify(t.calls.at(-1).query));
  r = await t.call('sms_paises');
  check('países: GET /sms-countries', t.calls.at(-1).path === '/sms-countries' && /Brasil/.test(r.text));
  r = await t.call('sms_faixas', { servico: 'whatsapp', pais: 187 });
  check('faixas: GET /sms-services/{service}/tiers?country', t.calls.at(-1).path === '/sms-services/whatsapp/tiers' && t.calls.at(-1).query.country === '187' && /premium/.test(r.text));
  r = await t.call('sms_comprar', { servico: 'whatsapp' });
  check('comprar sem confirmar: mostra o preço e não compra', t.posts(/sms-numbers$/).length === 0 && /8,20/.test(r.text) && /Nada foi cobrado/.test(r.text), r.text.slice(0, 250));
  r = await t.call('sms_comprar', { servico: 'whatsapp', ddd: '11', confirmar: true });
  const p1 = t.posts(/sms-numbers$/)[0];
  check('comprar com DDD: usa o preço com DDD no limite e em max_price_brl', p1?.body.max_price_brl === 11.5 && p1.body.ddd === '11', JSON.stringify(p1?.body));
  check('comprar: Idempotency-Key (cabeçalho, obrigatório) igual a idempotency_key (corpo), 8 a 100 caracteres', p1?.key && p1.key === p1.body.idempotency_key && p1.key.length >= 8 && p1.key.length <= 100, JSON.stringify(p1));
  check('comprar: informa a chave de repetição e o próximo passo', new RegExp(p1.key).test(r.text) && /sms_ver/.test(r.text) && /Cobrado/.test(r.text), r.text.slice(0, 300));
  await t.call('sms_comprar', { servico: 'whatsapp', pais: 187, faixa: '1.35', confirmar: true });
  const p2 = t.posts(/sms-numbers$/)[1];
  check('comprar com faixa: manda o tier exato da lista e o preço dela', p2?.body.tier === '1.3500' && p2.body.country === 187 && p2.body.max_price_brl === 12.1 && !('ddd' in p2.body), JSON.stringify(p2?.body));
  check('duas compras seguidas usam chaves diferentes', p1.key !== p2.key);
  r = await t.call('sms_comprar', { servico: 'whatsapp', pais: 187, faixa: '5.0', confirmar: true });
  check('faixa esgotada: não compra', t.posts(/sms-numbers$/).length === 2 && /esgotada|não existe/.test(r.text), r.text.slice(0, 200));
  r = await t.call('sms_comprar', { servico: 'whatsapp', preco_maximo: 5, confirmar: true });
  check('preço acima do preço máximo: não compra', t.posts(/sms-numbers$/).length === 2 && /passa do seu preço máximo/.test(r.text), r.text.slice(0, 200));
  r = await t.call('sms_comprar', { servico: 'whatsapp', ddd: '11', faixa: '1.0', confirmar: true });
  check('DDD e faixa juntos: recusado antes da API', r.error && t.posts(/sms-numbers$/).length === 2 && /não combinam/.test(r.text));
  r = await t.call('sms_comprar', { servico: 'naoexiste', confirmar: true });
  check('serviço sem estoque: não compra', t.posts(/sms-numbers$/).length === 2 && /não aparece/.test(r.text));
  r = await t.call('sms_comprar', { servico: 'whatsapp', chave_repeticao: 'minha-chave-123', confirmar: true });
  check('chave_repeticao informada é a usada (cabeçalho e corpo)', t.posts(/sms-numbers$/)[2].key === 'minha-chave-123' && t.posts(/sms-numbers$/)[2].body.idempotency_key === 'minha-chave-123');
  r = await t.call('sms_ver', { numero_id: 901 });
  check('ver: GET /sms-numbers/{id} traz o código', t.calls.at(-1).path === '/sms-numbers/901' && /739394/.test(r.text));
  r = await t.call('sms_cancelar', { numero_id: 901 });
  check('cancelar: POST /sms-numbers/{id}/cancel', t.calls.at(-1).method === 'POST' && t.calls.at(-1).path === '/sms-numbers/901/cancel');
}
{
  // SMS: limite de gasto, erros e repetição
  let n = 0;
  const base = [
    ['GET', /^\/sms-services$/, () => ok200({ data: [{ service: 'whatsapp', price_brl: 8.2 }] })],
  ];
  const t0 = await boot({ limit: 5, routes: base });
  let r = await t0.call('sms_comprar', { servico: 'whatsapp', confirmar: true });
  check('SMS acima do limite de gasto: recusa sem chamar a compra', t0.posts(/sms-numbers$/).length === 0 && /limite de gasto/.test(r.text));
  const t1 = await boot({ limit: 100, routes: [...base, ['POST', /^\/sms-numbers$/, () => (++n === 1 ? new Error('ETIMEDOUT') : ok200({ data: { id: 5, price_brl: 8.2 }, idempotent_replay: true }, 200))]] });
  r = await t1.call('sms_comprar', { servico: 'whatsapp', confirmar: true });
  const ps = t1.posts(/sms-numbers$/);
  check('SMS erro de rede: repete com a mesma chave', ps.length === 2 && ps[0].key === ps[1].key && ps[0].key === ps[1].body.idempotency_key, JSON.stringify(ps.map((x) => x.key)));
  const t2 = await boot({ limit: 100, routes: [...base, ['POST', /^\/sms-numbers$/, () => ok200({ error: 'unavailable', message: 'Sem número agora.' }, 422)]] });
  r = await t2.call('sms_comprar', { servico: 'whatsapp', confirmar: true });
  check('SMS 422: não repete e repassa o motivo', t2.posts(/sms-numbers$/).length === 1 && r.error && /unavailable/.test(r.text) && /Sem número agora/.test(r.text));
  const t3 = await boot({ limit: 100, routes: [...base, ['POST', /^\/sms-numbers$/, () => ok200({ error: 'insufficient_balance', amount_brl: 8.2, balance_brl: 1, missing_brl: 7.2 }, 402)]] });
  r = await t3.call('sms_comprar', { servico: 'whatsapp', confirmar: true });
  check('SMS 402: diz que falta saldo e quanto', t3.posts(/sms-numbers$/).length === 1 && r.error && /Saldo insuficiente/.test(r.text) && /7,20/.test(r.text), r.text.slice(0, 250));
  const t4 = await boot({ limit: 100, routes: [...base, ['POST', /^\/sms-numbers$/, () => ok200({ error: 'too_many_open', message: 'Conclua um número antes.' }, 429)]] });
  r = await t4.call('sms_comprar', { servico: 'whatsapp', confirmar: true });
  check('SMS 429 too_many_open: repassa a mensagem', r.error && /too_many_open/.test(r.text) && /Conclua um número/.test(r.text));
  const t5 = await boot({ limit: 100, routes: [['POST', /cancel$/, () => ok200({ error: 'too_early', message: 'Só a partir de cancel_available_at.', retry_after_seconds: 113 }, 409)]] });
  r = await t5.call('sms_cancelar', { numero_id: 7 });
  check('SMS cancelar cedo demais (409 too_early): diz quantos segundos esperar', r.error && /too_early/.test(r.text) && /113 segundos/.test(r.text), r.text);
  const t6 = await boot({ limit: 100, routes: [['POST', /cancel$/, () => ok200({ error: 'code_received', message: 'O código já chegou.' }, 409)]] });
  r = await t6.call('sms_cancelar', { numero_id: 7 });
  check('SMS cancelar com código já recebido (409): repassa', r.error && /code_received/.test(r.text) && /O código já chegou/.test(r.text));
}

// ───────────────────────── Carteira ─────────────────────────
console.log('\n# Carteira');
{
  let deposits = 0;
  const t = await boot({
    routes: [
      ['GET', /^\/wallet\/deposits\/31$/, () => ok200({ data: { id: 31, status: 'paid', amount_brl: 500, bonus_brl: 75 } })],
      ['GET', /^\/wallet\/deposits\/99$/, () => ok200({ error: 'not_found', message: 'Depósito não encontrado.' }, 404)],
      ['POST', /^\/wallet\/auto-renew$/, (c) => ok200({ data: { auto_renew_with_balance: c.body.enabled } })],
      ['POST', /^\/wallet\/deposits$/, () => (++deposits === 1 ? ok200({ error: 'bad_gateway', message: 'x' }, 502) : ok200({ data: { id: 32, status: 'pending', pix_copy_paste: '0002' } }, 201))],
    ],
  });
  let r = await t.call('ver_deposito', { deposito_id: 31 });
  check('ver_deposito: GET /wallet/deposits/{id}', t.calls.at(-1).path === '/wallet/deposits/31' && /paid/.test(r.text) && /75/.test(r.text));
  r = await t.call('ver_deposito', { deposito_id: 99 });
  check('ver_deposito inexistente (404): repassa', r.error && /not_found/.test(r.text));
  r = await t.call('carteira_renovacao_automatica', { ligar: false });
  check('carteira_renovacao_automatica: POST /wallet/auto-renew {enabled}', t.calls.at(-1).path === '/wallet/auto-renew' && t.calls.at(-1).body.enabled === false && /false/.test(r.text));
  r = await t.call('gerar_pix', { valor: 100, cpf_cnpj: '11222333000181', celular: '11987654321', nome_pagador: 'Cliente Final' });
  const d = t.posts(/wallet\/deposits$/)[0];
  check('gerar_pix: document, phone e payer_name do PAGADOR no corpo', d.body.amount === 100 && d.body.document === '11222333000181' && d.body.phone === '11987654321' && d.body.payer_name === 'Cliente Final', JSON.stringify(d.body));
  check('gerar_pix: Idempotency-Key (cabeçalho) igual a idempotency_key (corpo)', d.key && d.key === d.body.idempotency_key, JSON.stringify(d));
  check('gerar_pix: erro 5xx NÃO é repetido sozinho (a API não deduplica depósitos)', t.posts(/wallet\/deposits$/).length === 1 && r.error);
  const desc = (await t.client.listTools()).tools.find((x) => x.name === 'gerar_pix').description;
  check('gerar_pix: descrição diz que CPF e celular valem só para o Pix e não mudam a conta', /só para este Pix/.test(desc) && /não mudam o cadastro/.test(desc));
  const es = await boot({ site: 'es', routes: [['POST', /^\/wallet\/auto-renew$/, () => ok200({ error: 'auto_renew_disabled', message: 'La renovación automática no está disponible.' }, 403)]] });
  r = await es.call('carteira_renovacao_automatica', { ligar: true });
  check('.es: ligar a renovação é recusado pela API e a mensagem aparece', r.error && /auto_renew_disabled/.test(r.text));
}

// ───────────────────────── Textos e varredura ─────────────────────────
console.log('\n# Textos, 30 dias e nomes de terceiros');
{
  const t = await boot({ limit: 1 });
  const tools = (await t.client.listTools()).tools;
  const get = (n) => tools.find((x) => x.name === n)?.description ?? '';
  check('comprar e renovar do Número Virtual citam 30, 90, 360 e 720 dias', ['numero_virtual_comprar', 'numero_virtual_renovar'].every((n) => /30/.test(get(n)) && /90/.test(get(n)) && /360/.test(get(n)) && /720/.test(get(n))));
  check('nenhuma descrição do Número Virtual diz "mais 30 dias" ou "(30 dias)"', !tools.filter((x) => x.name.startsWith('numero_virtual')).some((x) => /mais 30 dias|\(30 dias\)|por 30 dias\./.test(x.description)));
  const schema = tools.find((x) => x.name === 'numero_virtual_comprar').inputSchema.properties;
  check('comprar: plano é um enum com os 4 códigos', JSON.stringify(schema.plano.enum) === JSON.stringify(['br-whatsapp-30d', 'br-whatsapp-90d', 'br-whatsapp-360d', 'br-whatsapp-720d']));
  check('toda ferramenta tem descrição', tools.every((x) => x.description && x.description.length > 20), tools.filter((x) => !x.description).map((x) => x.name).join(','));
  const nomes = NOMES;
  const all = tools.map((x) => x.name + ' ' + x.description + ' ' + JSON.stringify(x.inputSchema)).join('\n');
  check('nenhuma descrição ou parâmetro cita nome de terceiros', !nomes.test(all), all.match(nomes)?.[0]);
  const files = ['dist/api.js', 'dist/formats.js', 'dist/i18n.js', 'dist/index.js', 'dist/server.js', 'dist/tools.js', 'dist/virtual-numbers.js', 'dist/sms.js', 'dist/whatsapp-conta.js', 'README.md', 'CHANGELOG.md'];
  const hit = files.filter((f) => fs.existsSync(path.join(ROOT, f)) && nomes.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  check('varredura dos arquivos do pacote (sem whatsapp.js, que já era assim): nenhum nome de terceiros', hit.length === 0, hit.join(','));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  check('versão do package.json igual à do servidor', /^0\.\d+\.\d+$/.test(pkg.version) && (await import('../dist/server.js')).VERSION === pkg.version);
}

console.log(`\n${passed} verificações ok, ${failed.length} falha(s).`);
if (failed.length) {
  console.log('Falhas:\n - ' + failed.join('\n - '));
  process.exit(1);
}
console.log('TUDO OK');
