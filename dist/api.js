/**
 * Cliente da API v1 da ProxyBox (https://proxybox.com.br/api-docs).
 *
 * Só fala HTTP e devolve o JSON da API. Erros viram ApiError com o código e a
 * frase da própria API, para o agente explicar ao usuário sem inventar nada.
 */
export const SITE_URL = {
    br: 'https://proxybox.com.br',
    es: 'https://proxybox.es',
};
export class ApiError extends Error {
    status;
    code;
    retryAfter;
    body;
    constructor(status, code, message, retryAfter, body) {
        super(message);
        this.status = status;
        this.code = code;
        this.retryAfter = retryAfter;
        this.body = body;
    }
}
export class ProxyBoxApi {
    opts;
    fetchImpl;
    /** true quando a última resposta veio de uma chave de teste (sandbox): a escrita é só simulação. As ferramentas zeram antes de cada chamada. */
    sandbox = false;
    /** Cabeçalhos da última resposta recebida (0.10.1: Idempotent-Replayed, X-Invites-*). Leia logo depois da chamada: outra chamada troca o valor. */
    lastHeaders = null;
    constructor(opts) {
        this.opts = opts;
        this.fetchImpl = opts.fetchImpl ?? fetch;
    }
    get baseUrl() {
        return this.opts.baseUrl.replace(/\/+$/, '');
    }
    get(path, query) {
        return this.request('GET', path, { query });
    }
    /**
     * opts.retry: para chamadas que COBRAM e mandam chave de repetição. Só repete em erro de rede, tempo
     * esgotado ou 5xx (no máximo 2 vezes), sempre com os mesmos cabeçalhos e corpo, logo com a mesma chave.
     * Resposta 4xx nunca é repetida sozinha.
     */
    post(path, body, headers, opts = {}) {
        return this.request('POST', path, { body, headers, ...opts });
    }
    put(path, body) {
        return this.request('PUT', path, { body });
    }
    patch(path, body) {
        return this.request('PATCH', path, { body });
    }
    /** query: usada na confirmação das ações que tiram algo (?confirm=true), 0.10.1. */
    delete(path, query) {
        return this.request('DELETE', path, { query });
    }
    /** Valor de um cabeçalho da última resposta (minúsculas), ou null. */
    header(name) {
        return this.lastHeaders?.get(name.toLowerCase()) ?? null;
    }
    async request(method, path, opts) {
        const tries = opts.retry ? 3 : 1;
        for (let attempt = 1;; attempt++) {
            try {
                return await this.once(method, path, opts);
            }
            catch (e) {
                const transient = e instanceof ApiError && (e.status === 0 || e.status >= 500);
                if (!transient || attempt >= tries)
                    throw e;
                await (this.opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(500 * 3 ** (attempt - 1));
            }
        }
    }
    async once(method, path, { query, body, headers, timeoutMs }) {
        this.lastHeaders = null;
        const url = new URL(`${this.baseUrl}/api/v1${path}`);
        for (const [k, v] of Object.entries(query ?? {})) {
            if (v === undefined || v === null || v === '')
                continue;
            if (Array.isArray(v))
                v.forEach((item) => url.searchParams.append(`${k}[]`, String(item)));
            else
                url.searchParams.set(k, String(v));
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs ?? this.opts.timeoutMs ?? 60_000);
        let res;
        try {
            res = await this.fetchImpl(url, {
                method,
                signal: controller.signal,
                headers: {
                    Accept: 'application/json',
                    Authorization: `Bearer ${this.opts.token}`,
                    'User-Agent': this.opts.userAgent ?? 'proxybox-mcp',
                    ...(body ? { 'Content-Type': 'application/json' } : {}),
                    ...headers,
                },
                body: body ? JSON.stringify(body) : undefined,
            });
        }
        catch (e) {
            clearTimeout(timer);
            const aborted = e?.name === 'AbortError';
            throw new ApiError(0, aborted ? 'timeout' : 'network_error', aborted ? 'timeout' : String(e?.message ?? e));
        }
        // O tempo limite vale também para ler o corpo da resposta (uma resposta que trava no meio não prende a ferramenta).
        let text;
        try {
            text = await res.text();
        }
        catch (e) {
            const aborted = e?.name === 'AbortError';
            throw new ApiError(0, aborted ? 'timeout' : 'network_error', aborted ? 'timeout' : String(e?.message ?? e));
        }
        finally {
            clearTimeout(timer);
        }
        this.lastHeaders = res.headers;
        let json = null;
        try {
            json = text ? JSON.parse(text) : null;
        }
        catch {
            json = null;
        }
        if (res.headers.get('x-proxybox-sandbox') === 'true' || json?.sandbox === true || json?.data?.sandbox === true)
            this.sandbox = true;
        if (!res.ok) {
            // O tempo de espera vem no cabeçalho Retry-After e, na API nova, também no corpo (retry_after, retry_after_seconds).
            const retry = [res.headers.get('retry-after'), json?.retry_after, json?.retry_after_seconds].map(Number).find((n) => Number.isFinite(n) && n > 0);
            const code = json?.error ?? (res.status === 429 ? 'too_many_requests' : `http_${res.status}`);
            // Corpo que não é JSON (página de erro de proxy ou CDN, HTML) nunca é repassado ao usuário.
            const message = json?.message ?? firstValidationError(json) ?? (res.status >= 500 ? 'serviço indisponível' : `resposta inesperada (HTTP ${res.status})`);
            throw new ApiError(res.status, code, message, retry, json);
        }
        if (json === null) {
            // Apagar com resposta vazia e 2xx é sucesso (ex.: apagar o aviso automático).
            if (method === 'DELETE' && !text.trim())
                return {};
            throw new ApiError(res.status, 'invalid_response', 'resposta inesperada da API');
        }
        return json;
    }
}
/** Erro 422 de validação do Laravel: {"message": "...", "errors": {"campo": ["..."]}}. */
function firstValidationError(json) {
    const errors = json?.errors;
    if (!errors || typeof errors !== 'object')
        return undefined;
    const lines = Object.entries(errors).map(([field, msgs]) => `${field}: ${msgs[0]}`);
    return lines.join(' · ') || undefined;
}
