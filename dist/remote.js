/**
 * MCP remoto da ProxyBox (0.8.0): o mesmo conjunto de ferramentas, servido por HTTP em vez de rodar no computador
 * do cliente. É o que permite ligar o Claude (conector por endereço), o n8n e outros sem instalar nada.
 *
 *   proxybox-mcp --http [--port 8787] [--host 127.0.0.1]
 *
 * Como funciona
 *  - POST /mcp, no protocolo "Streamable HTTP", sem sessão (cada chamada é independente): qualquer cópia do
 *    servidor atende qualquer chamada.
 *  - A chave do usuário vem no cabeçalho `Authorization: Bearer pb_…` e é repassada à API da ProxyBox. Este
 *    servidor NÃO guarda chave, NÃO a escreve em log e NÃO tem banco: o que ele lembra (gasto da sessão e compras já
 *    feitas) fica só na memória, por chave, e some quando o processo reinicia.
 *  - Cabeçalhos opcionais: X-ProxyBox-Site (br ou es), X-ProxyBox-Limite-Gasto (teto da sessão; padrão 0 = só
 *    cota), X-ProxyBox-WhatsApp-Key (chave pbwa_… da instância).
 *  - Sem acesso a arquivos do servidor (media_path e save_path são recusados) e sem endereço de API trocável por
 *    cabeçalho: o destino é sempre o site da ProxyBox.
 *  - Limites: corpo de 1 MB, 120 chamadas por minuto por chave+IP, 64 chamadas ao mesmo tempo.
 *  - Quem hospeda põe um proxy reverso com HTTPS na frente (nginx, Cloudflare Tunnel): este processo fala HTTP
 *    simples e, por padrão, só escuta em 127.0.0.1.
 *
 * Autenticação por OAuth (claude.ai e ChatGPT sem colar cabeçalho) NÃO está incluída: hoje a chave vai no
 * cabeçalho, que o conector do Claude aceita em "cabeçalhos da requisição".
 */
import { createHash } from 'node:crypto';
import http from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ApiError, ProxyBoxApi, SITE_URL } from './api.js';
import { VERSION, createServer, diagnoseKey } from './server.js';
const MAX_BODY = 1024 * 1024;
const RATE_PER_MIN = 120;
const MAX_INFLIGHT = 64;
const MAX_PER_KEY = 8;
const MAX_BATCH = 5;
const IP_PER_MIN = 600;
const BAD_KEYS_PER_MIN = 10;
const BAD_KEY_TTL = 60 * 1000;
const KEY_INFO_TTL = 5 * 60 * 1000;
const STATE_TTL = 24 * 60 * 60 * 1000;
const KEY_RE = /^[\x21-\x7e]{12,200}$/;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const send = (res, status, body, headers = {}) => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json', 'cache-control': 'no-store', ...headers });
    res.end(text);
};
const rpcError = (res, status, code, message, headers) => send(res, status, { jsonrpc: '2.0', error: { code, message }, id: null }, headers);
export function createRemoteApp(opts = {}) {
    const env = opts.env ?? process.env;
    const defaultSite = (env.PROXYBOX_SITE ?? 'br').trim().toLowerCase() === 'es' ? 'es' : 'br';
    const apiUrl = opts.apiUrl ?? (env.PROXYBOX_API_URL?.trim() || undefined);
    const trustProxy = opts.trustProxy ?? env.TRUST_PROXY === '1';
    const log = opts.log ?? ((line) => console.error(line));
    const states = new Map(); // por chave (hash): { state, keyInfo, keyAt, seen, hits }
    let inflight = 0;
    const hitsByClient = new Map();
    const hitsByIp = new Map();
    const badByIp = new Map(); // chaves recusadas pela API, por IP (barra quem testa chaves em série)
    const badKeys = new Map(); // id da chave recusada -> até quando lembrar
    const perKey = new Map(); // chamadas em andamento por chave
    const gc = setInterval(() => {
        const now = Date.now();
        for (const [k, v] of states)
            if (now - v.seen > STATE_TTL)
                states.delete(k);
        for (const [k, v] of hitsByClient)
            if (now - v.at > 120000)
                hitsByClient.delete(k);
        for (const m of [hitsByIp, badByIp])
            for (const [k, v] of m)
                if (now - v.at > 120000)
                    m.delete(k);
        for (const [k, until] of badKeys)
            if (until < now)
                badKeys.delete(k);
    }, 10 * 60 * 1000);
    gc.unref?.();
    function clientIp(req) {
        if (trustProxy) {
            const cf = req.headers['cf-connecting-ip'];
            if (typeof cf === 'string' && cf)
                return cf;
            const xf = req.headers['x-forwarded-for'];
            if (typeof xf === 'string' && xf)
                return xf.split(',')[0].trim();
        }
        return req.socket.remoteAddress ?? '?';
    }
    /** Conta um acesso na janela de 1 minuto e diz se passou de `max`. */
    function hit(map, key, max) {
        const now = Date.now();
        const h = map.get(key);
        if (!h || now - h.at > 60000) {
            map.set(key, { at: now, n: 1 });
            return false;
        }
        h.n++;
        return h.n > max;
    }
    const limited = (clientKey) => hit(hitsByClient, clientKey, RATE_PER_MIN);
    async function readBody(req) {
        const chunks = [];
        let size = 0;
        for await (const c of req) {
            size += c.length;
            if (size > MAX_BODY)
                throw Object.assign(new Error('body_too_large'), { code: 'body_too_large' });
            chunks.push(c);
        }
        const raw = Buffer.concat(chunks).toString('utf8');
        return raw ? JSON.parse(raw) : undefined;
    }
    async function handleMcp(req, res) {
        const auth = String(req.headers.authorization ?? '');
        const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1] ?? '';
        const waKey = String(req.headers['x-proxybox-whatsapp-key'] ?? '').trim();
        if (!KEY_RE.test(token) && !(waKey && KEY_RE.test(waKey))) {
            return rpcError(res, 401, -32001, 'Envie a sua chave de API da ProxyBox no cabeçalho Authorization: Bearer <chave> (Painel → Chaves de API).', { 'www-authenticate': 'Bearer realm="proxybox-mcp"' });
        }
        const siteHeader = String(req.headers['x-proxybox-site'] ?? '').trim().toLowerCase();
        const site = siteHeader === 'es' || siteHeader === 'br' ? siteHeader : defaultSite;
        const limRaw = Number(String(req.headers['x-proxybox-limite-gasto'] ?? '0').replace(',', '.'));
        const spendLimitBrl = Number.isFinite(limRaw) && limRaw > 0 ? Math.min(limRaw, 100000) : 0;
        const id = sha(`${token}|${waKey}|${site}`).slice(0, 32);
        const ip = clientIp(req);
        if (hit(hitsByIp, ip, IP_PER_MIN) || limited(`${ip}|${id}`) || (badByIp.get(ip)?.n > BAD_KEYS_PER_MIN && Date.now() - badByIp.get(ip).at < 60000))
            return rpcError(res, 429, -32002, 'Muitas chamadas seguidas. Espere um minuto.', { 'retry-after': '60' });
        if ((badKeys.get(id) ?? 0) > Date.now())
            return rpcError(res, 401, -32001, 'Chave de API inválida ou revogada. Crie outra em Painel → Chaves de API.', { 'www-authenticate': 'Bearer realm="proxybox-mcp", error="invalid_token"' });
        if ((perKey.get(id) ?? 0) >= MAX_PER_KEY)
            return rpcError(res, 429, -32002, 'Chamadas demais ao mesmo tempo com esta chave. Espere uma terminar.', { 'retry-after': '5' });
        perKey.set(id, (perKey.get(id) ?? 0) + 1);
        let keyReleased = false;
        const releaseKey = () => { if (!keyReleased) {
            keyReleased = true;
            const n = (perKey.get(id) ?? 1) - 1;
            if (n <= 0)
                perKey.delete(id);
            else
                perKey.set(id, n);
        } };
        res.once('close', releaseKey);
        if (res.destroyed)
            releaseKey();
        let body;
        try {
            body = await readBody(req);
        }
        catch (e) {
            if (e.code === 'body_too_large')
                return rpcError(res, 413, -32600, 'Pedido grande demais (máximo 1 MB).');
            return rpcError(res, 400, -32700, 'JSON inválido.');
        }
        if (Array.isArray(body) && body.length > MAX_BATCH)
            return rpcError(res, 400, -32600, `Lote grande demais (máximo ${MAX_BATCH} mensagens por pedido).`);
        // Estado por chave, na memória: sessionId estável no dia (para a chave de repetição não mudar entre chamadas), gasto e compras.
        const day = new Date().toISOString().slice(0, 10);
        let entry = states.get(id);
        if (!entry) {
            entry = { state: { spent: 0, charged: new Set() }, keyInfo: null, keyAt: 0, seen: 0 };
            states.set(id, entry);
        }
        entry.seen = Date.now();
        if (token && (!entry.keyInfo || Date.now() - entry.keyAt > KEY_INFO_TTL)) {
            const probe = new ProxyBoxApi({ token, baseUrl: apiUrl ?? SITE_URL[site], userAgent: `proxybox-mcp/${VERSION} remote`, fetchImpl: opts.fetchImpl, sleep: opts.sleep });
            try {
                entry.keyInfo = await diagnoseKey(probe, { reseller: site !== 'es', attempts: 1 });
                entry.keyAt = Date.now();
                // A conferência da revenda falhou por motivo passageiro: tenta de novo em 15 segundos (não fica 5 minutos sem as ferramentas).
                if (entry.keyInfo.retryLater)
                    entry.keyAt = Date.now() - KEY_INFO_TTL + 15000;
            }
            catch (e) {
                if (e instanceof ApiError && e.status === 401) {
                    states.delete(id);
                    badKeys.set(id, Date.now() + BAD_KEY_TTL);
                    const bf = badByIp.get(ip);
                    badByIp.set(ip, !bf || Date.now() - bf.at > 60000 ? { at: Date.now(), n: 1 } : { at: bf.at, n: bf.n + 1 });
                    const msg = e.code === 'key_expired' ? 'Esta chave de API venceu. Crie outra em Painel → Chaves de API.' : 'Chave de API inválida ou revogada. Crie outra em Painel → Chaves de API.';
                    return rpcError(res, 401, -32001, msg, { 'www-authenticate': 'Bearer realm="proxybox-mcp", error="invalid_token"' });
                }
                // Sem resposta da API agora: segue com leitura apenas (o mais seguro) e confere de novo na próxima.
                entry.keyInfo = { write: false, sandbox: false, note: null };
                entry.keyAt = Date.now() - KEY_INFO_TTL + 15000;
            }
        }
        const { server } = await createServer({
            token, site, spendLimitBrl, apiUrl, whatsappKey: waKey, helpOnly: false, remote: true,
            sessionId: sha(`${token}|${day}`).slice(0, 24), state: entry.state, keyInfo: entry.keyInfo ?? undefined,
            fetchImpl: opts.fetchImpl, sleep: opts.sleep, helpCache: opts.helpCache, fetchHooks: opts.fetchHooks,
        });
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on('close', () => { transport.close().catch(() => { }); server.close().catch(() => { }); });
        await server.connect(transport);
        await transport.handleRequest(req, res, body);
        const clean = (v, n) => String(v ?? '').replace(/[^\w./-]/g, '?').slice(0, n);
        const first = Array.isArray(body) ? body[0] : body;
        return { tool: first?.method === 'tools/call' ? clean(first?.params?.name, 60) : clean(first?.method, 40) };
    }
    const handler = async (req, res) => {
        const started = Date.now();
        let url;
        try {
            url = new URL(req.url ?? '/', 'http://x');
        }
        catch {
            url = new URL('http://x/__invalido');
        }
        const cors = {
            'access-control-allow-origin': '*',
            'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id, x-proxybox-site, x-proxybox-limite-gasto, x-proxybox-whatsapp-key',
            'access-control-allow-methods': 'POST, OPTIONS',
            'access-control-max-age': '600',
        };
        for (const [k, v] of Object.entries(cors))
            res.setHeader(k, v);
        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            return res.end();
        }
        if (url.pathname === '/health' || url.pathname === '/saude') {
            return send(res, 200, { ok: true, versao: VERSION, modo: 'remoto', sessoes_em_memoria: states.size });
        }
        if (url.pathname === '/' || url.pathname === '') {
            return send(res, 200, `ProxyBox MCP ${VERSION} (remoto). Endereço do MCP: POST /mcp com Authorization: Bearer <sua chave de API>. Guia: ${SITE_URL.br}/docs/usar-proxybox-no-claude-cursor-mcp\n`);
        }
        if (url.pathname !== '/mcp') {
            return send(res, 404, { error: 'not_found' });
        }
        if (req.method !== 'POST') {
            return rpcError(res, 405, -32000, 'Use POST. Este MCP não mantém sessão nem stream.', { allow: 'POST, OPTIONS' });
        }
        if (inflight >= MAX_INFLIGHT)
            return rpcError(res, 503, -32003, 'Servidor ocupado. Tente de novo em instantes.', { 'retry-after': '5' });
        inflight++;
        let released = false;
        const release = () => { if (!released) {
            released = true;
            inflight--;
        } };
        // Se o cliente desiste no meio, a vaga é devolvida na hora (o pedido pode nunca terminar sozinho).
        res.once('close', release);
        if (res.destroyed)
            release();
        let info = null;
        try {
            info = await handleMcp(req, res);
        }
        catch (e) {
            if (!res.headersSent)
                rpcError(res, 500, -32603, 'Erro interno.');
            log(`[remoto] erro: ${String(e?.code ?? e?.name ?? 'erro')}`);
        }
        finally {
            release();
            // Log sem chave, sem cabeçalho e sem corpo: só o que foi chamado e quanto demorou.
            log(`[remoto] ${new Date().toISOString()} ${res.statusCode} ${info?.tool ?? '-'} ${Date.now() - started}ms`);
        }
    };
    return { handler, close: () => clearInterval(gc), stats: () => ({ states: states.size, inflight }) };
}
export async function startRemote({ port = 8787, host = '127.0.0.1', ...opts } = {}) {
    const app = createRemoteApp(opts);
    const server = http.createServer((req, res) => { app.handler(req, res).catch(() => { try {
        if (!res.headersSent)
            res.writeHead(500).end();
        else
            res.end();
    }
    catch { } }); });
    server.requestTimeout = 170000;
    server.headersTimeout = 30000;
    server.keepAliveTimeout = 15000;
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
    return { server, app, port: server.address().port, close: () => new Promise((r) => { app.close(); server.close(() => r()); server.closeAllConnections?.(); }) };
}
