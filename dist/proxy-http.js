/**
 * Acesso a uma página PELO proxy do cliente (HTTP CONNECT), só com módulos nativos do Node.
 * Serve a checar_site_pelo_proxy e a abrir_pagina_pelo_proxy.
 *
 * Travas (o assistente escolhe a URL, então o limite é nosso):
 *  - só GET, só http e https, só as portas 80, 443, 8080 e 8443;
 *  - nada de usuário e senha dentro da URL;
 *  - recusa localhost, nomes .local/.internal/.localhost e endereços IP privados, de loopback, link-local
 *    (inclui 169.254.169.254) e de rede compartilhada. (A chamada sai pelo proxy do cliente, longe da rede
 *    local; a trava existe para o assistente não ser usado como varredor e para não dar falsa impressão);
 *  - no máximo 3 redirecionamentos, e cada destino passa pelas mesmas travas;
 *  - corpo limitado (1,5 MB) e tempo total limitado;
 *  - o que volta é conteúdo de um site de terceiros: quem usa o resultado trata como NÃO confiável.
 * A senha do proxy nunca sai daqui: não entra em mensagem de erro nem em resposta.
 */
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
export const MAX_BYTES = 1.5 * 1024 * 1024;
export const ALLOWED_PORTS = new Set([80, 443, 8080, 8443]);
export class ProxyFetchError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}
const blocked = (m) => new ProxyFetchError('blocked_target', m);
function ipv4Parts(h) {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    return m ? m.slice(1).map(Number) : null;
}
function isPrivateIPv4([a, b]) {
    return (a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224);
}
/** IPv6 em 16 bytes (aceita "::" e IPv4 no final). null se não for um IPv6 válido. */
function ipv6Bytes(h) {
    let s = h;
    const tail = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
    if (tail) {
        const n = tail.slice(1).map(Number);
        if (n.some((x) => x > 255))
            return null;
        s = s.slice(0, tail.index) + ((n[0] << 8) | n[1]).toString(16) + ':' + ((n[2] << 8) | n[3]).toString(16);
    }
    const halves = s.split('::');
    if (halves.length > 2)
        return null;
    const head = halves[0] ? halves[0].split(':') : [];
    const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
    const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
    if (fill < 0 || (halves.length === 1 && head.length !== 8))
        return null;
    const groups = [...head, ...Array(fill).fill('0'), ...rest];
    if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g)))
        return null;
    const out = [];
    for (const g of groups) {
        const v = parseInt(g, 16);
        out.push(v >> 8, v & 255);
    }
    return out;
}
/** IPv6 que leva a uma rede interna: loopback, local, mapeado/NAT64/6to4 com IPv4 privado, multicast. */
function isBlockedIPv6(h) {
    const b = ipv6Bytes(h);
    if (!b)
        return true; // não entendi o endereço: recusa
    const allZeroTo = (n) => b.slice(0, n).every((x) => x === 0);
    if (allZeroTo(15))
        return true; // :: e ::1
    if (allZeroTo(10) && b[10] === 255 && b[11] === 255)
        return isPrivateIPv4(b.slice(12)); // ::ffff:a.b.c.d
    if (allZeroTo(12))
        return true; // ::a.b.c.d (compatível, obsoleto)
    if (b[0] === 0 && b[1] === 100 && b[2] === 255 && b[3] === 155 && b.slice(4, 12).every((x) => x === 0))
        return isPrivateIPv4(b.slice(12)); // 64:ff9b::/96 (NAT64)
    if (b[0] === 0x20 && b[1] === 0x02)
        return isPrivateIPv4(b.slice(2, 6)); // 2002::/16 (6to4)
    if ((b[0] & 0xfe) === 0xfc)
        return true; // fc00::/7
    if (b[0] === 0xfe && (b[1] & 0xc0) >= 0x80)
        return true; // fe80::/10 e fec0::/10
    if (b[0] === 0xff)
        return true; // multicast
    return false;
}
/** Valida a URL pedida. Devolve o objeto URL ou lança ProxyFetchError. */
export function checkTarget(raw, { allowPrivate = false, allowAnyPort = false } = {}) {
    let u;
    try {
        u = new URL(String(raw));
    }
    catch {
        throw new ProxyFetchError('invalid_url', 'Endereço inválido. Use um endereço completo, como https://exemplo.com.br/pagina.');
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:')
        throw new ProxyFetchError('invalid_url', 'Só endereços http e https.');
    if (u.username || u.password)
        throw blocked('Endereço com usuário e senha embutidos não é aceito.');
    const port = u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80;
    if (!allowAnyPort && !ALLOWED_PORTS.has(port))
        throw blocked(`Porta ${port} não permitida (só 80, 443, 8080 e 8443).`);
    // Sem o ponto final ("localhost." vale o mesmo que "localhost") e sem colchetes do IPv6.
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.+$/, '');
    if (!allowPrivate) {
        if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.lan') || host.endsWith('.localdomain') || !host.includes('.') && !host.includes(':')) {
            throw blocked('Endereço interno ou local não é aceito.');
        }
        const v4 = ipv4Parts(host);
        if (v4 && v4.every((n) => n <= 255) && isPrivateIPv4(v4))
            throw blocked('Endereço IP privado ou reservado não é aceito.');
        if (host.includes(':') && isBlockedIPv6(host))
            throw blocked('Endereço IP privado ou reservado não é aceito.');
    }
    return u;
}
/** Abre o túnel CONNECT até host:port pelo proxy. Devolve o socket já "dentro" do túnel. */
function openTunnel({ proxy, host, port, timeoutMs }) {
    return new Promise((resolve, reject) => {
        const sock = net.connect({ host: proxy.host, port: proxy.port });
        let buf = Buffer.alloc(0);
        const fail = (e) => { sock.destroy(); reject(e); };
        const timer = setTimeout(() => fail(new ProxyFetchError('timeout', 'O proxy não respondeu a tempo.')), timeoutMs);
        sock.once('error', (e) => { clearTimeout(timer); reject(new ProxyFetchError('proxy_unreachable', `Não consegui falar com o proxy (${e.code ?? 'erro de rede'}).`)); });
        // O proxy pode fechar sem responder ao CONNECT: não espera o tempo todo.
        sock.once('close', () => { clearTimeout(timer); reject(new ProxyFetchError('proxy_connect_failed', 'O proxy fechou a conexão sem responder.')); });
        sock.once('connect', () => {
            const auth = proxy.username ? `Proxy-Authorization: Basic ${Buffer.from(`${proxy.username}:${proxy.password ?? ''}`).toString('base64')}\r\n` : '';
            sock.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${auth}Proxy-Connection: keep-alive\r\n\r\n`);
        });
        const onData = (chunk) => {
            buf = Buffer.concat([buf, chunk]);
            const end = buf.indexOf('\r\n\r\n');
            if (end === -1) {
                if (buf.length > 16384)
                    fail(new ProxyFetchError('proxy_bad_response', 'Resposta estranha do proxy.'));
                return;
            }
            sock.off('data', onData);
            sock.removeAllListeners('close');
            clearTimeout(timer);
            const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(buf.subarray(0, end).toString('latin1'))?.[1]);
            if (status !== 200) {
                sock.destroy();
                reject(new ProxyFetchError(status === 407 ? 'proxy_auth' : 'proxy_connect_failed', status === 407
                    ? 'O proxy recusou o usuário e a senha (407).'
                    : `O proxy não conseguiu abrir a conexão com o site (resposta ${status || 'inválida'}).`));
                return;
            }
            const rest = buf.subarray(end + 4);
            if (rest.length)
                sock.unshift(rest);
            // Erro tardio de socket nunca pode derrubar o servidor MCP: o que importa já foi tratado pelo pedido.
            sock.on('error', () => { });
            resolve(sock);
        };
        sock.on('data', onData);
    });
}
function pickHeaders(h) {
    const keep = ['content-type', 'content-length', 'server', 'location', 'retry-after', 'cf-ray', 'x-cache', 'cache-control'];
    const out = {};
    for (const k of keep)
        if (h[k] !== undefined)
            out[k] = Array.isArray(h[k]) ? h[k].join(', ') : String(h[k]);
    return out;
}
function decode(buf, contentType) {
    const cs = /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1]?.toLowerCase() ?? 'utf-8';
    try {
        return new TextDecoder(cs, { fatal: false }).decode(buf);
    }
    catch {
        return new TextDecoder('utf-8', { fatal: false }).decode(buf);
    }
}
function oneHop({ proxy, url, timeoutMs, maxBytes, tlsOptions }) {
    return new Promise((resolve, reject) => {
        const started = Date.now();
        let finished = false;
        const done = (fn, v) => { if (!finished) {
            finished = true;
            clearTimeout(timer);
            fn(v);
        } };
        let tunnel = null;
        let req = null;
        const timer = setTimeout(() => { req?.destroy(); tunnel?.destroy(); done(reject, new ProxyFetchError('timeout', 'O site não respondeu a tempo.')); }, timeoutMs);
        const baseHeaders = {
            'User-Agent': 'Mozilla/5.0 (compatible; proxybox-mcp)',
            Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
            'Accept-Encoding': 'identity',
            'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.5',
            Connection: 'close',
        };
        const handle = (res) => {
            const chunks = [];
            let size = 0;
            let truncated = false;
            res.on('data', (c) => {
                if (truncated)
                    return;
                size += c.length;
                if (size > maxBytes) {
                    truncated = true;
                    chunks.push(c.subarray(0, c.length - (size - maxBytes)));
                    res.destroy();
                    return;
                }
                chunks.push(c);
            });
            const finish = () => {
                const body = Buffer.concat(chunks);
                done(resolve, {
                    status: res.statusCode ?? 0, headers: pickHeaders(res.headers), location: res.headers.location,
                    contentType: String(res.headers['content-type'] ?? ''), bytes: body.length, truncated, ms: Date.now() - started,
                    text: decode(body, String(res.headers['content-type'] ?? '')),
                });
            };
            res.on('end', finish);
            res.on('close', finish);
            res.on('error', () => finish());
        };
        const onError = (e) => {
            if (e instanceof ProxyFetchError)
                return done(reject, e);
            if (/CERT|SELF_SIGNED|ALTNAME|UNABLE_TO_VERIFY|EXPIRED/.test(String(e.code)))
                return done(reject, new ProxyFetchError('tls_invalid', `O site tem um certificado inválido ou vencido (${e.code}). O acesso foi recusado por segurança.`));
            done(reject, new ProxyFetchError('request_failed', `A conexão com o site falhou (${e.code ?? 'erro de rede'}).`));
        };
        (async () => {
            if (url.protocol === 'https:') {
                const port = url.port ? Number(url.port) : 443;
                tunnel = await openTunnel({ proxy, host: url.hostname, port, timeoutMs });
                const secure = tls.connect({ socket: tunnel, servername: url.hostname, ...tlsOptions });
                tunnel = secure;
                secure.on('error', onError);
                await new Promise((ok, no) => { secure.once('secureConnect', ok); secure.once('error', no); });
                // Sem `agent`: com agent:false o Node ignora createConnection e abriria uma conexão nova, fora do túnel.
                req = http.request({ createConnection: () => secure, method: 'GET', path: url.pathname + url.search, headers: { Host: url.host, ...baseHeaders } }, handle);
            }
            else {
                const auth = proxy.username ? { 'Proxy-Authorization': `Basic ${Buffer.from(`${proxy.username}:${proxy.password ?? ''}`).toString('base64')}` } : {};
                req = http.request({ host: proxy.host, port: proxy.port, agent: false, method: 'GET', path: url.href, headers: { Host: url.host, ...baseHeaders, ...auth } }, handle);
            }
            req.on('error', onError);
            req.end();
        })().catch(onError);
    });
}
/** Busca a URL pelo proxy, seguindo até maxRedirects redirecionamentos. */
export async function fetchViaProxy({ proxy, url, timeoutMs = 25000, maxBytes = MAX_BYTES, maxRedirects = 3, hooks = {} }) {
    if (!proxy?.host || !proxy?.port)
        throw new ProxyFetchError('no_http_port', 'Este proxy não tem porta HTTP.');
    let current = checkTarget(url, hooks);
    const chain = [];
    const t0 = Date.now();
    for (let hop = 0;; hop++) {
        const left = Math.max(3000, timeoutMs - (Date.now() - t0));
        const r = await oneHop({ proxy, url: current, timeoutMs: left, maxBytes, tlsOptions: hooks.tlsOptions });
        const redirect = [301, 302, 303, 307, 308].includes(r.status) && r.location;
        if (redirect && hop < maxRedirects) {
            let next;
            try {
                next = checkTarget(new URL(r.location, current).href, hooks);
            }
            catch (e) {
                throw e instanceof ProxyFetchError ? new ProxyFetchError(e.code, `Redirecionamento recusado: ${e.message}`) : e;
            }
            chain.push({ status: r.status, to: next.href });
            current = next;
            continue;
        }
        return { ...r, finalUrl: current.href, redirects: chain, totalMs: Date.now() - t0 };
    }
}
// ——— leitura do conteúdo ———
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', copy: '©' };
const MAX_HTML = 400_000;
/** Tira trechos entre aberturas e fechamentos (comentários, script, style…) em tempo linear, sem regex preguiçosa. */
function stripBlocks(s, open, close) {
    let out = '';
    let i = 0;
    const lower = s.toLowerCase();
    for (;;) {
        const a = lower.indexOf(open, i);
        if (a === -1) {
            out += s.slice(i);
            return out;
        }
        out += s.slice(i, a) + ' ';
        const b = lower.indexOf(close, a + open.length);
        if (b === -1)
            return out; // sem fechamento: o resto é descartado
        i = b + close.length;
    }
}
/** Troca cada <...> por um espaço, em tempo linear. */
function stripTags(s) {
    let out = '';
    let i = 0;
    for (;;) {
        const a = s.indexOf('<', i);
        if (a === -1)
            return out + s.slice(i);
        const b = s.indexOf('>', a + 1);
        if (b === -1)
            return out + s.slice(i);
        out += s.slice(i, a) + ' ';
        i = b + 1;
    }
}
export function htmlToText(html) {
    let s = String(html).slice(0, MAX_HTML);
    s = stripBlocks(s, '<!--', '-->');
    for (const tag of ['script', 'style', 'noscript', 'template', 'svg'])
        s = stripBlocks(s, '<' + tag, '</' + tag + '>');
    s = s.replace(/<\/(p|div|section|article|header|footer|li|tr|h[1-6]|ul|ol|table|blockquote|pre)>|<br\s*\/?>|<hr\s*\/?>/gi, '\n');
    s = stripTags(s);
    s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
        if (e[0] === '#') {
            const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
        }
        return ENT[e.toLowerCase()] ?? m;
    });
    return s.replace(/[ \t\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
export function pageTitle(html) {
    const head = String(html).slice(0, MAX_HTML);
    const lower = head.toLowerCase();
    const a = lower.indexOf('<title');
    if (a === -1)
        return '';
    const gt = lower.indexOf('>', a);
    if (gt === -1 || gt - a > 500)
        return '';
    const b = lower.indexOf('</title', gt);
    const inner = head.slice(gt + 1, b === -1 ? gt + 1 + 600 : Math.min(b, gt + 1 + 600));
    return htmlToText(inner).replace(/\s+/g, ' ').slice(0, 200);
}
const CHALLENGE = /(just a moment|attention required|checking your browser|verify you are (a )?human|captcha|unusual traffic|access denied|request blocked|are you a robot|cf-chl|pardon our interruption|you have been blocked|acesso negado|verificando seu navegador)/i;
/** Resume, sem opinar demais, se parece que o site barrou o acesso. */
export function verdict(r) {
    const text = `${pageTitle(r.text)} ${r.text.slice(0, 6000)}`;
    if (r.status === 429)
        return { ok: false, label: 'limite', note: 'O site respondeu 429 (muitas requisições). Espere e tente de novo, ou use outro IP.' };
    if (r.status === 403 || r.status === 401)
        return { ok: false, label: 'bloqueado', note: `O site respondeu ${r.status}: provavelmente barrou este IP ou pediu login.` };
    if (CHALLENGE.test(text) && (r.status >= 400 || /text\/html/i.test(r.contentType)))
        return { ok: false, label: 'desafio', note: 'A página parece um desafio anti-robô (captcha ou verificação). O IP chegou ao site, mas não passou direto.' };
    if (r.status >= 500)
        return { ok: false, label: 'erro_do_site', note: `O site respondeu ${r.status}: problema do lado dele.` };
    if (r.status >= 200 && r.status < 400)
        return { ok: true, label: 'acessou', note: 'O site respondeu normalmente por este IP.' };
    return { ok: false, label: 'outro', note: `O site respondeu ${r.status}.` };
}
