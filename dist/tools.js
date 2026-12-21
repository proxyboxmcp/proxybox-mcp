/**
 * Ferramentas do MCP. Cada uma chama a API v1 da ProxyBox, exceto as de
 * montagem (exportar_proxy, configurar_navegador), que só formatam os dados
 * de um proxy que a API já devolveu.
 *
 * Regras de dinheiro (comprar, renovar_proxy):
 *   1. sempre cota antes, pela própria API;
 *   2. sem confirmar=true, devolve só a cotação;
 *   3. com confirmar=true, só cobra se couber no limite de gasto da sessão
 *      (PROXYBOX_LIMITE_GASTO, em reais; padrão 0 = só cota);
 *   4. manda Idempotency-Key (cabeçalho) e idempotency_key (corpo), com o mesmo valor, então repetir a mesma
 *      chamada não cobra duas vezes. Em erro de rede ou 5xx a chamada é repetida sozinha, com a mesma chave;
 *      resposta 4xx nunca é repetida sozinha.
 */
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ApiError, SITE_URL } from './api.js';
import { registerVirtualNumberTools } from './virtual-numbers.js';
import { registerSmsTools } from './sms.js';
import { registerAccountWhatsappTools } from './whatsapp-conta.js';
import { registerBatchTools } from './lote.js';
import { registerKeyTools } from './chave.js';
import { registerResellerTools } from './revenda.js';
import { BROWSER_TARGETS, EXPORT_FORMATS, browserSnippet, exportLine } from './formats.js';
const READ = { readOnlyHint: true, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
const MONEY = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true };
const LOCAL = { readOnlyHint: true, openWorldHint: false };
export function registerTools(server, ctx) {
    const { api, site, t } = ctx;
    const p = t.params;
    // chave_repeticao (0.9.2): só para comprar ou renovar DE PROPÓSITO a mesma coisa de novo; vira hash, nunca vai crua.
    const repeatKey = z.string().regex(/^[A-Za-z0-9:_-]{8,64}$/).optional();
    // Estado da sessão (gasto e compras já feitas). No MCP remoto ele vive por chave, fora desta função, para valer entre chamadas.
    const state = ctx.state ?? { spent: 0, charged: new Set() };
    // Cobranças que podem ter acontecido (erro de rede ou 5xx depois de enviadas): chave -> { before, counted }. Vive junto do gasto, por chave de API no remoto.
    state.pending ??= new Map();
    /** Soma ao gasto da sessão, menos quando a chave é de teste (nada foi cobrado). */
    const addSpentBrl = (v) => { if (!api.sandbox && Number.isFinite(v) && v > 0)
        state.spent += v; };
    /** Devolve ao limite um valor contado como gasto possível que se provou não cobrado. */
    const unSpendBrl = (v) => { if (Number.isFinite(v) && v > 0)
        state.spent = Math.max(0, state.spent - v); };
    /** Uma compra por vez por sessão: confere o teto, cobra e soma o gasto sem que duas chamadas em paralelo vejam o mesmo saldo. */
    const lock = (fn) => {
        const run = (state.chain ?? Promise.resolve()).then(() => fn());
        state.chain = run.then(() => { }, () => { });
        return run;
    };
    /** Idempotency-Keys de compras e renovações que já cobraram nesta sessão. */
    const charged = state.charged;
    const registered = [];
    const ok = (data, summary) => {
        // Chave de teste (sandbox): a escrita é simulada. Avisa e troca o "Cobrado R$ …" (que seria falso) pelo aviso.
        let note = summary;
        if (api.sandbox) {
            const rest = (summary ?? '').replace(/Cobrado\s+(?:R\$|US\$)\s*[\d.,]+\.\s*(?:Limite restante nesta sessão|Límite restante en esta sesión):\s*(?:R\$|US\$)\s*[\d.,]+\.?/, '').trim();
            note = t.msg.sandbox + (rest ? ' ' + rest : '');
        }
        // structuredContent: o mesmo dado em JSON para quem lê máquina (precisa ser um objeto; lista ou valor solto vai em { data }).
        const structured = data !== null && typeof data === 'object' && !Array.isArray(data) ? data : { data };
        return { content: [{ type: 'text', text: (note ? note + '\n\n' : '') + JSON.stringify(data, null, 2) }], structuredContent: structured };
    };
    const fail = (text) => ({ content: [{ type: 'text', text }], isError: true });
    const explain = (e) => {
        if (e instanceof ApiError) {
            const m = t.msg;
            const apiMessage = e.body?.message ?? '';
            if (e.status === 401)
                return fail(e.code === 'key_expired' ? m.keyExpired(apiMessage) : m.unauthenticated);
            if (e.status === 403 && e.code === 'forbidden')
                return fail(m.readOnly);
            if (e.status === 403 && e.code === 'ip_not_allowed')
                return fail(m.ipNotAllowed(apiMessage));
            if (e.status === 403 && e.code === 'product_not_allowed')
                return fail(m.productNotAllowed(apiMessage));
            if (e.status === 402)
                return fail(m.insufficient(e.body?.missing_brl) + (apiMessage ? ` ${apiMessage}` : ''));
            if (e.status === 429) {
                if (e.code === 'daily_limit_reached')
                    return fail(m.dailyLimit(apiMessage));
                // Limite de chamadas por minuto: respeita o retry_after (corpo ou cabeçalho) e diz quanto esperar.
                if (e.code === 'rate_limited' || e.code === 'too_many_requests')
                    return fail(m.rateLimited(e.retryAfter));
                return fail(`${e.code}: ${e.message}` + (e.retryAfter ? m.waitSeconds(e.retryAfter) : ''));
            }
            if (e.status === 0)
                return fail(m.network);
            return fail(`${e.code}: ${e.message}` + (e.status === 409 && e.retryAfter ? m.waitSeconds(e.retryAfter) : ''));
        }
        return fail(String(e?.message ?? e));
    };
    /** Registra a ferramenta e transforma qualquer exceção em resposta de erro legível. */
    const tool = (name, annotations, shape, run) => {
        server.registerTool(name, { description: t.tools[name], inputSchema: shape, annotations }, (async (args) => {
            api.sandbox = false;
            try {
                return await run(args);
            }
            catch (e) {
                return explain(e);
            }
        }));
        registered.push(name);
    };
    // userKey (chave_repeticao do modelo, 0.9.2): nunca vai crua; vira hash junto com a operação e os dados, e uma chave nova é outra compra.
    const idempotencyKey = (op, args, userKey) => 'mcp-' + createHash('sha256').update(userKey ? `rep|${userKey}|${op}|${JSON.stringify(args)}` : `${ctx.sessionId}|${op}|${JSON.stringify(args)}`).digest('hex').slice(0, 40);
    const left = () => Math.max(0, ctx.spendLimitBrl - state.spent);
    const brl = (v) => t.money(v);
    /** Valor da cotação no idioma e moeda do site. */
    const quoteTotal = (q) => q?.currency === 'USD' && typeof q?.total_usd === 'number' ? t.money(q.total_usd) : brl(Number(q?.total_brl ?? 0));
    const proxyId = z.number().int().positive().describe(p.proxy_id);
    const page = z.number().int().min(1).optional().describe(p.pagina);
    // ——— Consulta ———
    tool('catalogo', READ, {}, async () => ok((await api.get('/catalog')).data, t.msg.catalogNote || undefined));
    tool('cotar', READ, {
        plano: z.string().min(1).describe(p.plano),
        quantidade: z.number().int().min(1).optional().describe(p.quantidade),
        periodo: z.number().int().min(1).optional().describe(p.periodo),
        pais: z.string().length(2).optional().describe(p.pais),
        protocolo: z.enum(['http', 'socks5']).optional().describe(p.protocolo),
        dispositivos_extra: z.number().int().min(0).optional().describe(p.dispositivos_extra),
        renovar_ids: z.array(z.number().int().positive()).optional().describe(p.renovar_ids),
    }, async (a) => {
        const q = (await api.get('/quote', a)).data;
        return ok(q, t.msg.quoteOnly(quoteTotal(q)));
    });
    const dateStr = (desc) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe(desc);
    const perPage = z.number().int().min(1).max(100).optional().describe(p.por_pagina);
    tool('listar_proxies', READ, {
        status: z.enum(['active', 'provisioning', 'expired', 'canceled', 'replaced', 'error']).optional().describe(p.status_proxy),
        referencia: z.string().max(100).optional().describe(p.referencia_filtro),
        plano: z.string().max(80).optional().describe(p.plano_filtro),
        pais: z.string().length(2).optional().describe(p.pais_filtro),
        vence_antes: dateStr(p.data),
        vence_depois: dateStr(p.data),
        criado_depois: dateStr(p.data),
        por_pagina: perPage,
        pagina: page,
    }, async (a) => ok(await api.get('/proxies', {
        status: a.status,
        reference: a.referencia,
        sku: a.plano,
        country: a.pais?.toUpperCase(),
        expires_before: a.vence_antes,
        expires_after: a.vence_depois,
        created_after: a.criado_depois,
        page: a.pagina,
        per_page: a.por_pagina ?? 100,
    })));
    tool('ver_proxy', READ, { proxy_id: proxyId }, async ({ proxy_id }) => ok((await api.get(`/proxies/${proxy_id}`)).data));
    tool('saldo', READ, {}, async () => ok((await api.get('/wallet')).data));
    tool('extrato_carteira', READ, {
        direcao: z.enum(['in', 'out']).optional().describe(p.direcao),
        tipo: z.string().max(40).optional().describe(p.tipo_lancamento),
        de: dateStr(p.data),
        ate: dateStr(p.data),
        por_pagina: perPage,
        pagina: page,
    }, async (a) => ok(await api.get('/wallet/transactions', { direction: a.direcao, type: a.tipo, from: a.de, to: a.ate, per_page: a.por_pagina, page: a.pagina })));
    if (site === 'br')
        tool('ver_deposito', READ, { deposito_id: z.number().int().positive().describe(p.deposito_id) }, async ({ deposito_id }) => ok((await api.get(`/wallet/deposits/${deposito_id}`)).data));
    tool('listar_pedidos', READ, {
        status: z.enum(['delivered', 'processing', 'awaiting_payment']).optional().describe(p.status_pedido),
        referencia: z.string().max(100).optional().describe(p.referencia_filtro),
        plano: z.string().max(80).optional().describe(p.plano_filtro),
        criado_depois: dateStr(p.data),
        atualizado_desde: dateStr(p.data),
        por_pagina: perPage,
        pagina: page,
    }, async (a) => ok(await api.get('/orders', {
        status: a.status,
        reference: a.referencia,
        sku: a.plano,
        created_after: a.criado_depois,
        updated_since: a.atualizado_desde,
        per_page: a.por_pagina,
        page: a.pagina,
    })));
    tool('ver_pedido', READ, { numero: z.string().min(1).describe(p.numero_pedido) }, async ({ numero }) => ok((await api.get(`/orders/${encodeURIComponent(numero)}`)).data));
    tool('situacao_troca', READ, { troca_id: z.number().int().positive().optional().describe(p.troca_id), proxy_id: proxyId.optional() }, async ({ troca_id, proxy_id }) => {
        if (troca_id)
            return ok((await api.get(`/replacements/${troca_id}`)).data);
        if (proxy_id)
            return ok((await api.get(`/proxies/${proxy_id}/replacement`)).data);
        return fail('troca_id | proxy_id');
    });
    tool('listar_numeros_sms', READ, { pagina: page }, async ({ pagina }) => ok(await api.get('/sms-numbers', { page: pagina })));
    // ——— Montagem (sem chamada nova no site) ———
    tool('exportar_proxy', LOCAL, {
        proxy_id: proxyId,
        formato: z.enum(EXPORT_FORMATS).describe(p.formato),
    }, async ({ proxy_id, formato }) => {
        const proxy = (await api.get(`/proxies/${proxy_id}`)).data;
        if (proxy.password == null)
            return fail(t.msg.noSecret);
        return ok({ proxy_id, formato, linha: exportLine(proxy, formato) });
    });
    tool('configurar_navegador', LOCAL, {
        proxy_id: proxyId,
        alvo: z.enum(BROWSER_TARGETS).describe(p.alvo),
    }, async ({ proxy_id, alvo }) => {
        const proxy = (await api.get(`/proxies/${proxy_id}`)).data;
        if (proxy.password == null)
            return fail(t.msg.noSecret);
        return { content: [{ type: 'text', text: '```\n' + browserSnippet(proxy, alvo) + '\n```' }] };
    });
    // ——— Número Virtual (.com.br completo; no .es sem webhook e sem aviso por e-mail, que a API não oferece lá) ———
    const vn = registerVirtualNumberTools({ site, ApiError, server, api, ok, fail, explain, registered, READ, WRITE, MONEY, brl, left, charged, idempotencyKey, lock, spendGate: (total, confirmar, again) => spendGate(total, confirmar, again), addSpent: addSpentBrl, msg: t.msg });
    vn.read();
    // SMS avulso (só proxybox.com.br).
    const sms = site === 'br'
        ? registerSmsTools({ server, api, ok, fail, explain, registered, READ, WRITE, MONEY, brl, left, charged, lock, spendGate: (total, confirmar, again) => spendGate(total, confirmar, again), addSpent: addSpentBrl, msg: t.msg })
        : null;
    sms?.read();
    // Instâncias de WhatsApp pela API de conta (só proxybox.com.br).
    const waAccount = site === 'br'
        ? registerAccountWhatsappTools({ server, api, ok, fail, explain, registered, READ, WRITE, MONEY, brl, left, charged, idempotencyKey, lock, spendGate: (total, confirmar, again) => spendGate(total, confirmar, again), addSpent: addSpentBrl, msg: t.msg })
        : null;
    waAccount?.read();
    // Revenda (0.9.0): só aparece para chave de conta de revenda aprovada com a API de revenda ligada (conferido em diagnoseKey).
    const reseller = site === 'br' && ctx.keyInfo?.reseller === true
        ? registerResellerTools({ v2: ctx.keyInfo?.resellerV2 === true, server, api, ok, fail, explain, registered, READ, WRITE, MONEY, brl, left, limit: () => ctx.spendLimitBrl, charged, pending: state.pending, idempotencyKey, lock, spendGate: (total, confirmar, again) => spendGate(total, confirmar, again), addSpent: addSpentBrl, unSpend: unSpendBrl, msg: t.msg })
        : null;
    reseller?.read();
    // 0.10.0: catálogo, serviços por cliente, pedidos e marca (consulta), só com o catálogo liberado na conta.
    if (ctx.keyInfo?.resellerCatalog === true)
        reseller?.readCatalog();
    // 0.10.1: consultas da API de revenda de 16/12/2026 (renovar/trocar plano, números, WhatsApp do cliente, IA própria, avisos).
    if (ctx.keyInfo?.resellerV2 === true)
        reseller?.readV2({ catalog: ctx.keyInfo?.resellerCatalog === true, agents: ctx.keyInfo?.resellerAgents !== false });
    // Chave (situação) e ferramentas em lote / acesso pelo proxy.
    registerKeyTools({ server, api, ok, explain, registered, READ, site, version: ctx.version ?? '', info: ctx.keyInfo ?? { write: ctx.canWrite, sandbox: false }, getSpent: () => state.spent, limit: ctx.spendLimitBrl });
    const batch = registerBatchTools({ server, api, ok, fail, explain, registered, READ, WRITE, site, fetchHooks: ctx.fetchHooks, state });
    if (!ctx.canWrite)
        return registered;
    // ——— Ação ———
    tool('testar_proxy', WRITE, { proxy_id: proxyId }, async ({ proxy_id }) => {
        try {
            return ok((await api.post(`/proxies/${proxy_id}/test`)).data);
        }
        catch (e) {
            // Proxy que não respondeu volta 422 com o diagnóstico em "data": é o resultado do teste, não falha do MCP.
            if (e instanceof ApiError && e.status === 422 && e.body?.data)
                return ok(e.body.data);
            throw e;
        }
    });
    tool('pedir_troca_ip', WRITE, { proxy_id: proxyId, motivo: z.string().min(3).max(500).describe(p.motivo) }, async ({ proxy_id, motivo }) => ok(await api.post(`/proxies/${proxy_id}/replace`, { motivo }, { 'Idempotency-Key': idempotencyKey('replace', { proxy_id, motivo }) })));
    tool('renovacao_automatica', WRITE, { proxy_id: proxyId, ligar: z.boolean().describe(p.ligar), periodo: z.number().int().min(1).optional().describe(p.periodo) }, async ({ proxy_id, ligar, periodo }) => ok((await api.post(`/proxies/${proxy_id}/auto-renew`, { enabled: ligar, period: periodo })).data));
    tool('cancelar_renovacao', { ...WRITE, destructiveHint: true }, { proxy_id: proxyId }, async ({ proxy_id }) => ok((await api.post(`/proxies/${proxy_id}/cancel`)).data));
    tool('renovar_proxy', MONEY, {
        proxy_id: proxyId,
        periodo: z.number().int().min(1).optional().describe(p.periodo),
        chave_repeticao: repeatKey.describe(p.chave_repeticao),
        confirmar: z.boolean().optional().describe(p.confirmar),
    }, async ({ proxy_id, periodo, chave_repeticao, confirmar }) => {
        if (site === 'es') {
            const res = (await api.post(`/proxies/${proxy_id}/renew`)).data;
            return ok(res, t.msg.esCheckout(res.checkout_url));
        }
        const proxy = (await api.get(`/proxies/${proxy_id}`)).data;
        const q = (await api.get('/quote', { plano: proxy.sku, renovar_ids: [proxy_id], periodo })).data;
        if (q.available === false)
            return ok(q, t.msg.unavailable);
        const total = Number(q.total_brl);
        const key = idempotencyKey('renew', { proxy_id, periodo }, chave_repeticao);
        return lock(async () => {
            const gate = spendGate(total, confirmar, charged.has(key));
            if (gate)
                return ok(q, gate);
            const res = await api.post(`/proxies/${proxy_id}/renew`, { payment_method: 'wallet', period: periodo ?? 1, idempotency_key: key }, { 'Idempotency-Key': key }, { retry: true });
            if (!res.idempotent_replay)
                addSpentBrl(total);
            charged.add(key);
            return ok(res.data ?? res, res.idempotent_replay ? t.msg.replay : t.msg.spent(brl(total), brl(left())));
        });
    });
    tool('comprar', MONEY, {
        plano: z.string().min(1).describe(p.plano),
        quantidade: z.number().int().min(1).default(1).describe(p.quantidade),
        periodo: z.number().int().min(1).optional().describe(p.periodo),
        pais: z.string().length(2).optional().describe(p.pais),
        protocolo: z.enum(['http', 'socks5']).optional().describe(p.protocolo),
        dispositivos_extra: z.number().int().min(0).optional().describe(p.dispositivos_extra),
        regiao: z.string().min(1).max(60).optional().describe(p.regiao),
        finalidade: z.string().min(1).max(60).optional().describe(p.finalidade),
        referencia: z.string().min(1).max(100).optional().describe(p.referencia),
        renovacao_automatica: z.boolean().optional().describe(p.renovacao_automatica),
        chave_repeticao: repeatKey.describe(p.chave_repeticao),
        confirmar: z.boolean().optional().describe(p.confirmar),
    }, async (a) => {
        const q = (await api.get('/quote', { plano: a.plano, quantidade: a.quantidade, periodo: a.periodo, pais: a.pais, protocolo: a.protocolo, dispositivos_extra: a.dispositivos_extra })).data;
        if (site === 'es') {
            if (q.available === false)
                return ok(q, t.msg.unavailable);
            const url = new URL(`${SITE_URL.es}/checkout/${encodeURIComponent(a.plano)}`);
            url.searchParams.set('quantity', String(a.quantidade));
            if (a.periodo)
                url.searchParams.set('period', String(a.periodo));
            if (a.pais)
                url.searchParams.set('country', a.pais.toUpperCase());
            return ok({ cotacao: q, checkout_url: url.toString() }, `${t.msg.quoteOnly(quoteTotal(q))}\n${t.msg.esCheckout(url.toString())}`);
        }
        if (q.available === false)
            return ok(q, t.msg.unavailable);
        const total = Number(q.total_brl);
        const body = {
            sku: a.plano,
            quantity: a.quantidade,
            period: a.periodo,
            country: a.pais?.toUpperCase(),
            protocol: a.protocolo,
            extra_devices: a.dispositivos_extra,
            region: a.regiao,
            purpose: a.finalidade,
            reference: a.referencia,
            auto_renew: a.renovacao_automatica,
        };
        const key = idempotencyKey('order', body, a.chave_repeticao);
        // Repetir uma compra já feita nesta sessão não cobra de novo (a API devolve o mesmo pedido), mas continua pedindo confirmar=true.
        return lock(async () => {
            const gate = spendGate(total, a.confirmar, charged.has(key));
            if (gate)
                return ok(q, gate);
            const res = await api.post('/orders', { ...body, idempotency_key: key }, { 'Idempotency-Key': key }, { retry: true });
            if (!res.idempotent_replay)
                addSpentBrl(total);
            charged.add(key);
            return ok(res.data ?? res, res.idempotent_replay ? t.msg.replay : t.msg.spent(brl(total), brl(left())));
        });
    });
    tool('gerar_pix', WRITE, {
        valor: z.number().positive().describe(p.valor),
        cpf_cnpj: z.string().optional().describe(p.cpf_cnpj),
        celular: z.string().optional().describe(p.celular),
        nome_pagador: z.string().max(120).optional().describe(p.nome_pagador),
    }, async ({ valor, cpf_cnpj, celular, nome_pagador }) => {
        if (site === 'es')
            return fail(t.msg.esNoPix);
        // Chave nova a cada Pix (cada chamada é um depósito novo). A API ainda não deduplica depósitos, então
        // esta chamada NÃO é repetida sozinha: uma repetição geraria outro Pix.
        const key = 'mcp-pix-' + randomUUID();
        const res = await api.post('/wallet/deposits', { amount: valor, document: cpf_cnpj, phone: celular, payer_name: nome_pagador, idempotency_key: key }, { 'Idempotency-Key': key });
        return ok(res.data ?? res);
    });
    tool('carteira_renovacao_automatica', WRITE, { ligar: z.boolean().describe(p.ligar) }, async ({ ligar }) => ok((await api.post('/wallet/auto-renew', { enabled: ligar })).data));
    tool('renomear_proxy', WRITE, { proxy_id: proxyId, nome: z.string().min(1).max(80).describe(p.nome_proxy) }, async ({ proxy_id, nome }) => ok((await api.patch(`/proxies/${proxy_id}`, { label: nome })).data));
    tool('cancelar_pedido', { ...WRITE, destructiveHint: true }, { numero: z.string().min(1).describe(p.numero_pedido), confirmar: z.boolean().optional().describe(p.confirmar) }, async ({ numero, confirmar }) => {
        if (!confirmar)
            return ok((await api.get(`/orders/${encodeURIComponent(numero)}`)).data, t.msg.cancelOrderAsk);
        return ok((await api.post(`/orders/${encodeURIComponent(numero)}/cancel`)).data);
    });
    vn.write();
    sms?.write();
    waAccount?.write();
    reseller?.write();
    if (ctx.keyInfo?.resellerCatalog === true)
        reseller?.writeCatalog();
    if (ctx.keyInfo?.resellerV2 === true)
        reseller?.writeV2({ catalog: ctx.keyInfo?.resellerCatalog === true, agents: ctx.keyInfo?.resellerAgents !== false });
    batch.write();
    return registered;
    /** Devolve a frase de bloqueio, ou null quando pode cobrar. */
    function spendGate(total, confirmar, again = false) {
        if (!Number.isFinite(total) || total <= 0)
            return t.msg.badTotal;
        if (!confirmar)
            return t.msg.quoteOnly(brl(total)) + (ctx.spendLimitBrl <= 0 ? '\n' + t.msg.limitZero : '');
        if (ctx.spendLimitBrl <= 0)
            return t.msg.limitZero;
        if (!again && total > left() + 1e-9)
            return t.msg.overLimit(brl(total), brl(left()));
        return null;
    }
}
