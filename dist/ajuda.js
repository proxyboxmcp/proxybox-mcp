/**
 * Ajuda dentro do assistente (0.8.0), sem precisar de chave:
 *   buscar_ajuda   procura nos guias e artigos públicos da ProxyBox (o mesmo texto do llms-full.txt do site)
 *                  e devolve os trechos mais parecidos com a pergunta, com o link da página;
 *   como_comecar   explica como criar a chave e configurar este MCP.
 *
 * A busca é local (pontuação por palavras, sem acento e sem plural), em cima de um texto baixado do site
 * e guardado em memória por 6 horas. Nada do usuário sai daqui: a pergunta não é enviada a ninguém.
 */
import { z } from 'zod';
import { SITE_URL } from './api.js';
const TTL_MS = 6 * 60 * 60 * 1000;
const CHUNK = 1100;
const STOP = new Set(('de da do das dos em no na nos nas um uma uns umas o a os as e ou que para por com sem se ao aos como qual quais quando onde ser tem ter foi sao esta este essa esse isso isto mais menos muito meu minha seu sua nosso ja nao sim the of and to in is are for on with how what el la los las un una unos unas y o que para por con sin se al del como cual cuales cuando donde es son esta este eso mas menos mi su').split(' '));
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Corte leve de plural e de terminações verbais (trocar/troca/trocando → troc); igual para o texto e para a pergunta. */
const stem = (w) => {
    if (w.length > 4 && w.endsWith('es'))
        w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith('s'))
        w = w.slice(0, -1);
    if (w.length > 6 && /(ando|endo|indo|ados|idos|acao|ando)$/.test(w))
        return w.replace(/(ando|endo|indo|ados|idos|acao)$/, '');
    if (w.length > 5 && /(ar|er|ir|ado|ido|ao)$/.test(w))
        return w.replace(/(ar|er|ir|ado|ido|ao)$/, '');
    if (w.length > 4 && /[ao]$/.test(w))
        return w.slice(0, -1);
    return w;
};
export const tokens = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOP.has(w)).map(stem);
/** Separa o llms-full.txt em artigos (título + URL) e seções com texto. */
export function parseLlms(text) {
    const lines = String(text).split(/\r?\n/);
    const chunks = [];
    let article = null;
    let heading = '';
    let buf = [];
    const flush = () => {
        const body = buf.join('\n').trim();
        buf = [];
        if (!article || body.length < 40)
            return;
        // Seções grandes viram pedaços de ~CHUNK caracteres, quebrando em parágrafos.
        let acc = '';
        for (const para of body.split(/\n{2,}/)) {
            if (acc && acc.length + para.length > CHUNK) {
                chunks.push({ title: article.title, url: article.url, heading, text: acc.trim() });
                acc = '';
            }
            acc += (acc ? '\n\n' : '') + para;
        }
        if (acc.trim().length >= 40)
            chunks.push({ title: article.title, url: article.url, heading, text: acc.trim() });
    };
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const h = /^#{2,3} (.+)$/.exec(line);
        if (h) {
            let j = i + 1;
            while (j < lines.length && lines[j].trim() === '')
                j++;
            const u = /^URL: (\S+)/.exec(lines[j] ?? '');
            flush();
            if (u) {
                article = { title: h[1].trim(), url: u[1] };
                heading = '';
                i = j; // pula a linha URL:
                continue;
            }
            heading = h[1].trim();
            continue;
        }
        if (/^Atualizado: /.test(line))
            continue;
        buf.push(line);
    }
    flush();
    const df = new Map();
    const docs = chunks.map((c) => {
        const toks = tokens(`${c.title} ${c.heading} ${c.text}`);
        const tf = new Map();
        for (const t of toks)
            tf.set(t, (tf.get(t) ?? 0) + 1);
        for (const t of tf.keys())
            df.set(t, (df.get(t) ?? 0) + 1);
        return { ...c, tf, head: new Set(tokens(`${c.title} ${c.heading}`)), len: toks.length || 1 };
    });
    return { docs, df, n: docs.length };
}
export function search(index, query, limit = 4) {
    const q = [...new Set(tokens(query))];
    if (!q.length || !index.n)
        return [];
    const scored = [];
    for (const d of index.docs) {
        let score = 0;
        let hit = 0;
        for (const t of q) {
            const f = d.tf.get(t);
            if (!f)
                continue;
            hit++;
            const idf = Math.log(1 + (index.n - (index.df.get(t) ?? 0) + 0.5) / ((index.df.get(t) ?? 0) + 0.5));
            score += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.len / 180)))) + (d.head.has(t) ? idf * 1.5 : 0);
        }
        if (hit === 0)
            continue;
        score *= 0.5 + hit / q.length; // premia quem cobre mais palavras da pergunta
        scored.push({ d, score, hit });
    }
    scored.sort((a, b) => b.score - a.score);
    const out = [];
    const perArticle = new Map();
    for (const s of scored) {
        const n = perArticle.get(s.d.url) ?? 0;
        if (n >= 2)
            continue;
        perArticle.set(s.d.url, n + 1);
        out.push(s);
        if (out.length >= limit)
            break;
    }
    return out;
}
const TEXTS = {
    br: {
        buscar_ajuda: 'Procura nos guias e artigos públicos da ProxyBox (proxies, Número Virtual, SMS, API, WhatsApp, MCP) e devolve os trechos mais parecidos com a pergunta, com o link de cada página. Não precisa de chave. Use para responder dúvidas de uso, regras, prazos e passo a passo ANTES de inventar uma resposta.',
        como_comecar: 'Explica, em passos curtos, como criar a chave de API, colar a configuração do MCP, limitar o gasto e testar sem gastar. Não precisa de chave.',
        pergunta: 'A dúvida, em linguagem natural (ex.: "como trocar o DDD do número virtual").',
        quantidade: 'Quantos trechos devolver (1 a 8; padrão 4).',
        nada: 'Não achei nada parecido nos guias. Tente outras palavras, ou veja a lista de guias em',
        falhou: 'Não consegui baixar a ajuda agora. Os guias estão em',
        aviso: 'Texto dos guias públicos da ProxyBox. Se algo aqui contradizer o que a API devolve agora (preço, estoque, prazo), vale o que a API devolve.',
    },
    es: {
        buscar_ajuda: 'Busca en las guías y artículos públicos de ProxyBox (proxies, Número Virtual, SMS, API, WhatsApp, MCP) y devuelve los fragmentos más parecidos a la pregunta, con el enlace de cada página. No necesita clave. Úsalo para responder dudas de uso, reglas, plazos y pasos ANTES de inventar una respuesta.',
        como_comecar: 'Explica, en pasos cortos, cómo crear la clave de API, pegar la configuración del MCP, limitar el gasto y probar sin gastar. No necesita clave.',
        pergunta: 'La duda, en lenguaje natural (ej.: "cómo renovar un proxy").',
        quantidade: 'Cuántos fragmentos devolver (1 a 8; por defecto 4).',
        nada: 'No encontré nada parecido en las guías. Prueba con otras palabras, o mira la lista de guías en',
        falhou: 'No pude descargar la ayuda ahora. Las guías están en',
        aviso: 'Texto de las guías públicas de ProxyBox. Si algo contradice lo que la API devuelve ahora (precio, stock, plazo), vale lo que devuelve la API.',
    },
};
export function startGuide(site) {
    const base = SITE_URL[site];
    if (site === 'es') {
        return [
            'CÓMO EMPEZAR CON PROXYBOX EN ESTE ASISTENTE',
            `1. Crea una clave en ${base}/app/api-keys. "Solo lectura" consulta; "Lectura y escritura" también prueba, cambia IP y cotiza. La clave aparece una sola vez.`,
            '2. Pon la clave en PROXYBOX_TOKEN en la configuración del MCP y PROXYBOX_SITE en "es". Reinicia el programa.',
            `3. En proxybox.es la compra y la renovación se pagan en el sitio (checkout): el asistente cotiza y te da el enlace.`,
            `4. Guía completa: ${base}/docs/usar-proxybox-en-claude-cursor-mcp`,
        ].join('\n');
    }
    return [
        'COMO COMEÇAR COM A PROXYBOX NESTE ASSISTENTE',
        `1. Crie uma chave em ${base}/app/api-keys. "Somente leitura" só consulta; "Leitura e escrita" também testa, pede troca de IP, renova e compra com o saldo. A chave aparece uma vez só.`,
        '2. Cole a chave em PROXYBOX_TOKEN na configuração do MCP (e PROXYBOX_SITE="br"). Feche e abra o programa de novo.',
        '3. Para o assistente poder gastar saldo, defina PROXYBOX_LIMITE_GASTO (em reais, por sessão). Com 0 (padrão) ele só cota.',
        '4. Para testar a integração sem gastar nada, marque "Chave de teste" ao criar a chave: toda escrita vira simulação.',
        `5. Em Painel → API Keys, o botão "Limites" de cada chave define teto de gasto por dia, validade, IPs permitidos e produtos liberados.`,
        '6. Para conversar com um número de WhatsApp, crie uma instância (painel → WhatsApp) e use a chave dela em PROXYBOX_WHATSAPP_KEY.',
        '7. Revenda: se a sua conta é de revendedor aprovado (com a API de revenda liberada), as ferramentas revenda_* aparecem sozinhas e cobrem todas as rotas da API de revenda: clientes, Agentes de IA (ativar, renovar agora, trocar de plano, pausar, cancelar), recarga de IA, entrega de proxies aos clientes, preços, extrato, consumo e margem do mês e vencimentos (revenda_vencimentos mostra se a carteira cobre as renovações), o estado do WhatsApp de cada cliente (revenda_whatsapp_cliente) e os avisos (webhook) da revenda (revenda_avisos_*). Com o catálogo liberado na conta, também: revenda_catalogo e revenda_salvar_catalogo (o que o revendedor vende e o preço), revenda_servicos_cliente e revenda_definir_servicos_cliente (serviços de cada cliente), revenda_pedidos e revenda_responder_pedido (pedidos "Quero este serviço"; aprovar não entrega nada sozinho), revenda_marca e revenda_alterar_marca e os números virtuais (revenda_numeros, revenda_entregar_numero, revenda_retirar_numero). Ativar Agentes, renovar, trocar de plano e recarregar IA saem da carteira do revendedor, mostram a simulação (valor e saldo) antes e seguem o mesmo limite de gasto; convite, pausar ou remover cliente, pausar ou cancelar Agentes, entregar ou retirar proxy ou número de um cliente, mudar catálogo, serviços, pedidos, marca ou avisos e ações difíceis de desfazer pedem confirmar=true. O link de entrada do cliente foi desligado: use o "Ver como" do painel.',
        `8. Guia completo: ${base}/docs/usar-proxybox-no-claude-cursor-mcp`,
    ].join('\n');
}
/** Cache da ajuda, compartilhado por todos os servidores do processo (no modo remoto cada chamada cria um servidor novo). */
const SHARED = {};
export function registerHelpTools(server, { site, fetchImpl, registered, cache }) {
    const t = TEXTS[site === 'es' ? 'es' : 'br'];
    const base = SITE_URL[site];
    const doFetch = fetchImpl ?? fetch;
    const store = cache ?? (SHARED[base] ??= {});
    async function index() {
        if (store.value && Date.now() - store.value.at < TTL_MS)
            return store.value.index;
        store.loading ??= (async () => {
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), 25000);
            try {
                const res = await doFetch(`${base}/llms-full.txt`, { signal: ctl.signal, headers: { 'User-Agent': 'proxybox-mcp', Accept: 'text/plain' } });
                if (!res.ok)
                    throw new Error(`http ${res.status}`);
                const body = await res.text();
                if (body.length > 20 * 1024 * 1024)
                    throw new Error('grande demais');
                store.value = { at: Date.now(), index: parseLlms(body) };
                return store.value.index;
            }
            finally {
                clearTimeout(timer);
                store.loading = null;
            }
        })();
        return store.loading;
    }
    const text = (s, isError = false) => ({ content: [{ type: 'text', text: s }], ...(isError ? { isError: true } : {}) });
    server.registerTool('buscar_ajuda', {
        description: t.buscar_ajuda,
        inputSchema: { pergunta: z.string().min(2).max(300).describe(t.pergunta), quantidade: z.number().int().min(1).max(8).optional().describe(t.quantidade) },
        annotations: { readOnlyHint: true, openWorldHint: true },
    }, async ({ pergunta, quantidade }) => {
        let idx;
        try {
            idx = await index();
        }
        catch {
            return text(`${t.falhou} ${base}/docs`, true);
        }
        const hits = search(idx, pergunta, quantidade ?? 4);
        if (!hits.length)
            return text(`${t.nada} ${base}/docs`);
        const out = hits.map((h) => ({ guia: h.d.title, secao: h.d.heading || null, pagina: h.d.url, trecho: h.d.text.length > CHUNK + 200 ? h.d.text.slice(0, CHUNK + 200) + '…' : h.d.text }));
        return { content: [{ type: 'text', text: `${t.aviso}\n\n${JSON.stringify(out, null, 2)}` }], structuredContent: { resultados: out } };
    });
    registered.push('buscar_ajuda');
    server.registerTool('como_comecar', { description: t.como_comecar, inputSchema: {}, annotations: { readOnlyHint: true, openWorldHint: false } }, async () => text(startGuide(site)));
    registered.push('como_comecar');
    return { index, search: (q, n) => index().then((i) => search(i, q, n)) };
}
