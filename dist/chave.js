/**
 * A chave de API, em português claro (0.8.0):
 *   situacao_da_chave   o que esta chave pode fazer AGORA: leitura ou escrita, se é de teste, quais produtos estão
 *                       liberados, quanto do limite de gasto desta sessão já foi usado.
 *
 * A conferência dos produtos usa só leituras leves (uma por produto, no máximo 5), que a API conta na cota de
 * leitura da chave (120 por minuto). Nada é escrito, comprado ou cobrado.
 */
import { ApiError } from './api.js';
const PRODUCTS = [
    { id: 'proxies', br: 'Proxies e pedidos', es: 'Proxies y pedidos', path: '/proxies', query: { per_page: 1 }, sites: ['br', 'es'] },
    { id: 'carteira', br: 'Carteira', es: 'Saldo', path: '/wallet', sites: ['br', 'es'] },
    { id: 'numero_virtual', br: 'Número Virtual', es: 'Número Virtual', path: '/virtual-numbers/catalog', sites: ['br'] },
    { id: 'sms', br: 'SMS avulso', es: 'SMS', path: '/sms-services', sites: ['br'] },
    { id: 'whatsapp', br: 'Instâncias de WhatsApp (conta)', es: 'WhatsApp', path: '/whatsapp/instances', sites: ['br'] },
];
/** Traduz o resultado de uma leitura de teste para uma linha clara. */
function classify(e) {
    if (!(e instanceof ApiError))
        return { liberado: null, motivo: 'não consegui conferir agora' };
    if (e.status === 0)
        return { liberado: null, motivo: 'sem conexão com a ProxyBox agora' };
    if (e.status === 401 && e.code === 'key_expired')
        return { liberado: false, motivo: 'chave vencida', codigo: 'key_expired' };
    if (e.status === 401)
        return { liberado: false, motivo: 'chave inválida ou revogada', codigo: 'unauthenticated' };
    if (e.status === 403 && e.code === 'ip_not_allowed')
        return { liberado: false, motivo: 'este endereço IP não está na lista da chave', codigo: 'ip_not_allowed' };
    if (e.status === 403 && e.code === 'product_not_allowed')
        return { liberado: false, motivo: 'a chave não tem permissão para este produto', codigo: 'product_not_allowed' };
    if (e.status === 404 && e.code === 'not_available')
        return { liberado: false, motivo: 'não liberado para esta conta', codigo: 'not_available' };
    if (e.status === 429)
        return { liberado: null, motivo: 'limite de chamadas agora; tente em instantes', codigo: e.code };
    return { liberado: null, motivo: `${e.code}: ${e.message}`.slice(0, 160) };
}
export async function probeProducts(api, site) {
    const out = [];
    for (const p of PRODUCTS.filter((x) => x.sites.includes(site))) {
        try {
            await api.get(p.path, p.query);
            out.push({ produto: site === 'es' ? p.es : p.br, liberado: true });
        }
        catch (e) {
            out.push({ produto: site === 'es' ? p.es : p.br, ...classify(e) });
        }
    }
    return out;
}
const T = {
    br: {
        desc: 'Mostra o que a chave de API usada por este assistente pode fazer agora: se é só de leitura ou de leitura e escrita, se é uma chave de teste (escrita simulada), quais produtos estão liberados (proxies, carteira, Número Virtual, SMS, WhatsApp), e quanto do limite de gasto desta sessão já foi usado. Só lê; não cobra nada. Use quando algo der "sem permissão", "chave vencida" ou "IP não permitido".',
        read: 'leitura', write: 'leitura e escrita',
        test: 'CHAVE DE TESTE: toda escrita é simulada (nada é cobrado nem gravado).',
        ro: 'Esta chave é só de leitura: o assistente não compra, não renova e não testa proxies. Para isso, crie uma chave de leitura e escrita em Painel → API Keys.',
        zero: 'O limite de gasto desta sessão está em zero: o assistente só cota. Para permitir compras, defina PROXYBOX_LIMITE_GASTO (em reais) na configuração do MCP.',
        fix: 'Para ajustar validade, IPs permitidos, produtos e teto diário da chave, use o botão "Limites" em Painel → API Keys.',
    },
    es: {
        desc: 'Muestra qué puede hacer ahora la clave de API que usa este asistente: si es de solo lectura o de lectura y escritura, qué productos están habilitados y cuánto del límite de gasto de esta sesión se ha usado. Solo lee; no cobra nada. Úsalo cuando algo dé "sin permiso", "clave caducada" o "IP no permitida".',
        read: 'lectura', write: 'lectura y escritura',
        test: 'CLAVE DE PRUEBA: toda escritura es simulada (no se cobra ni se guarda nada).',
        ro: 'Esta clave es de solo lectura: el asistente no puede probar, cambiar IP ni cotizar compras con enlace de pago. Para eso, crea una clave de lectura y escritura en tu panel de claves de API.',
        zero: 'En proxybox.es la compra se paga en el sitio: el asistente cotiza y te da el enlace del checkout.',
        fix: 'Las claves de API se gestionan en el panel (Claves de API).',
    },
};
export function registerKeyTools(h) {
    const { server, api, ok, explain, registered, READ, site, version, info, getSpent, limit } = h;
    const t = T[site === 'es' ? 'es' : 'br'];
    server.registerTool('situacao_da_chave', { description: t.desc, inputSchema: {}, annotations: READ }, (async () => {
        api.sandbox = false;
        try {
            const produtos = await probeProducts(api, site);
            // Revenda (0.9.0): a conferência já foi feita ao abrir a sessão; só mostra o que foi achado.
            if (info.reseller && site === 'br')
                produtos.push({ produto: 'Revenda (clientes, Agentes de IA, proxies entregues, consumo e extrato)', liberado: true });
            if (info.resellerCatalog && site === 'br')
                produtos.push({ produto: 'Revenda: catálogo de serviços, pedidos dos clientes, marca e números virtuais', liberado: true });
            if (info.resellerV2 && site === 'br')
                produtos.push({ produto: 'Revenda: renovar e trocar plano dos Agentes, WhatsApp do cliente, avisos (webhook)', liberado: true });
            const spent = getSpent();
            const avisos = [];
            if (info.sandbox)
                avisos.push(t.test);
            if (!info.write)
                avisos.push(t.ro);
            if (info.write && site === 'br' && limit <= 0)
                avisos.push(t.zero);
            if (site === 'es')
                avisos.push(t.zero);
            const bloqueios = produtos.filter((p) => p.liberado === false);
            if (bloqueios.length && site === 'br')
                avisos.push(t.fix);
            return ok({
                versao_do_mcp: version, site, permissao: info.write ? t.write : t.read, chave_de_teste: !!info.sandbox,
                limite_de_gasto_da_sessao: limit, gasto_na_sessao: Math.round(spent * 100) / 100, restante: Math.max(0, Math.round((limit - spent) * 100) / 100),
                ...(info.reseller && site === 'br' ? { conta_de_revenda: true } : {}),
                produtos,
            }, avisos.join(' ') || undefined);
        }
        catch (e) {
            return explain(e);
        }
    }));
    registered.push('situacao_da_chave');
}
