/**
 * SMS avulso (só proxybox.com.br): número para receber um código por SMS, de qualquer serviço e de mais de 200
 * países, com o saldo da carteira. A lista dos números já comprados continua em listar_numeros_sms.
 *
 * Dinheiro (sms_comprar): consulta o preço antes, só cobra com confirmar=true e dentro do limite de gasto,
 * e manda sempre max_price_brl igual ao preço consultado, então se o preço subir no meio a compra é recusada
 * sem cobrar. A chave de repetição (cabeçalho Idempotency-Key, obrigatório na API, e idempotency_key no corpo)
 * é NOVA a cada compra: na API, pedido que terminou sem número continua assim com a mesma chave, e comprar
 * outro número exige chave nova. Em erro de rede ou 5xx a mesma chamada é repetida sozinha com a mesma chave;
 * para repetir de propósito uma compra que não deu resposta, passe chave_repeticao.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
const DESC = {
    sms_servicos: 'SMS avulso: serviços com número disponível agora e o preço (e o preço com DDD, no Brasil). Com pais, mostra os serviços daquele país; com linha, os da linha escolhida. Preço e estoque mudam a cada minuto.',
    sms_paises: 'SMS avulso: países à venda (id, nome, sigla e prefixo). O Brasil (id 73) é o padrão quando nenhum país é informado.',
    sms_faixas: 'SMS avulso: faixas de preço de um serviço num país, da mais barata à mais cara, com a quantidade disponível. O valor de "tier" vai em sms_comprar (campo faixa).',
    sms_comprar: 'SMS avulso: compra um número para receber um código por SMS, com o saldo da carteira. Consulta o preço antes; só cobra com confirmar=true e dentro do limite de gasto. Se o preço subir antes da compra, ela é recusada sem cobrar. Depois, peça o SMS no aplicativo e consulte com sms_ver a cada 10 segundos. Sem código no prazo, o número é cancelado e o valor volta para a carteira.',
    sms_ver: 'SMS avulso: consulta um número comprado (waiting, received, expired, cancelled, refunded ou failed). Traz o código quando chegou. A API consulta o número no máximo a cada 5 segundos; se consultar antes, devolve o estado guardado e diz em quantos segundos olhar de novo (espere 5 segundos ou mais entre as consultas).',
    sms_cancelar: 'SMS avulso: cancela um número que ainda espera o código e devolve o valor para a carteira. Cada número só aceita cancelamento a partir de cancel_available_at; antes disso a resposta diz quantos segundos esperar.',
};
const P = {
    servico: 'Código do serviço, como aparece em sms_servicos (campo service), por exemplo "whatsapp".',
    pais: 'Id do país, como em sms_paises. Sem ele, Brasil (73).',
    linha: 'Número da linha (2 ou 3). Sem ele, a Linha 1.',
    ddd: 'DDD com dois dígitos (só no Brasil; tem preço próprio, maior). Não combina com faixa.',
    faixa: 'Faixa de preço (valor de "tier" em sms_faixas, por exemplo "1.3500"). Sem ela, a mais barata. Não combina com ddd.',
    preco_maximo: 'Preço máximo aceito, em reais. Se o preço de agora for maior, nada é comprado.',
    chave_repeticao: 'Só para repetir uma compra que ficou sem resposta (8 a 100 caracteres): use a chave que a resposta anterior informou. Sem ela, cada chamada é uma compra nova.',
    confirmar: 'true para cobrar de verdade. Sem isso, só mostra o preço.',
    numero_id: 'Id do número SMS (campo id de sms_comprar ou de listar_numeros_sms).',
};
const MSG = {
    noService: (s) => `O serviço "${s}" não aparece com número disponível agora. Veja os serviços acima e tente outro, ou outro país. Nada foi cobrado.`,
    noTier: (t) => `A faixa "${t}" não existe ou está esgotada agora. Veja as faixas acima. Nada foi cobrado.`,
    noPrice: 'Não foi possível saber o preço de agora para este pedido. Nada foi cobrado.',
    aboveMax: (price, max) => `O preço de agora (R$ ${Number(price).toFixed(2).replace('.', ',')}) passa do seu preço máximo (R$ ${Number(max).toFixed(2).replace('.', ',')}). Nada foi cobrado.`,
    dddTier: 'DDD e faixa de preço não combinam: use só um dos dois. Nada foi cobrado.',
    next: (id, key) => `Próximo passo: peça o SMS no aplicativo e consulte com sms_ver (numero_id ${id}) a cada 10 segundos até o status deixar de ser waiting. Se não houver resposta a esta compra, repita com chave_repeticao="${key}" para não comprar duas vezes.`,
    replay: 'Esta compra já tinha sido feita: é o mesmo pedido, nada foi cobrado de novo.',
};
export function registerSmsTools(h) {
    const { server, api, ok, fail, explain, registered, READ, WRITE, MONEY, brl, left, charged, lock, spendGate, addSpent, msg } = h;
    const tool = (name, annotations, shape, run) => {
        server.registerTool(name, { description: DESC[name], inputSchema: shape, annotations }, (async (args) => {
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
    const id = z.number().int().positive().describe(P.numero_id);
    const service = z.string().min(1).max(80).describe(P.servico);
    const country = z.number().int().min(1).optional().describe(P.pais);
    const line = z.number().int().min(1).optional().describe(P.linha);
    return {
        read() {
            tool('sms_servicos', READ, { pais: country, linha: line }, async ({ pais, linha }) => ok(await api.get('/sms-services', { country: pais, line: linha })));
            tool('sms_paises', READ, {}, async () => ok(await api.get('/sms-countries')));
            tool('sms_faixas', READ, { servico: service, pais: country, linha: line }, async ({ servico, pais, linha }) => ok((await api.get(`/sms-services/${encodeURIComponent(servico)}/tiers`, { country: pais, line: linha })).data));
            tool('sms_ver', READ, { numero_id: id }, async ({ numero_id }) => {
                const res = await api.get(`/sms-numbers/${numero_id}`);
                const wait = Number(res.next_check_after_seconds);
                return ok(res.data ?? res, Number.isFinite(wait) && wait > 0 ? `Estado guardado: consultado há pouco. Olhe de novo em ${wait} segundos ou mais.` : undefined);
            });
        },
        write() {
            tool('sms_comprar', MONEY, {
                servico: service,
                pais: country,
                linha: line,
                ddd: z.string().regex(/^[0-9]{2}$/).optional().describe(P.ddd),
                faixa: z.string().regex(/^[0-9]+(\.[0-9]+)?$/).optional().describe(P.faixa),
                preco_maximo: z.number().positive().optional().describe(P.preco_maximo),
                chave_repeticao: z.string().min(8).max(100).optional().describe(P.chave_repeticao),
                confirmar: z.boolean().optional().describe(P.confirmar),
            }, async (a) => {
                if (a.ddd && a.faixa)
                    return fail(MSG.dddTier);
                // 1. Preço de agora, pela própria API.
                let price = null;
                let tierValue;
                let listing;
                if (a.faixa) {
                    listing = (await api.get(`/sms-services/${encodeURIComponent(a.servico)}/tiers`, { country: a.pais, line: a.linha })).data;
                    const tier = (listing?.tiers ?? []).find((t) => Number(t.tier) === Number(a.faixa));
                    if (!tier || tier.available === 0)
                        return ok(listing, MSG.noTier(a.faixa));
                    price = Number(tier.price_brl);
                    tierValue = String(tier.tier);
                }
                else {
                    listing = await api.get('/sms-services', { country: a.pais, line: a.linha });
                    const row = (listing?.data ?? []).find((s) => s.service === a.servico);
                    if (!row)
                        return ok(listing, MSG.noService(a.servico));
                    price = Number(a.ddd ? (row.price_with_ddd_brl ?? row.price_brl) : row.price_brl);
                }
                if (!Number.isFinite(price) || price <= 0)
                    return fail(MSG.noPrice);
                if (a.preco_maximo != null && price > a.preco_maximo + 1e-9)
                    return ok({ servico: a.servico, preco_brl: price }, MSG.aboveMax(price, a.preco_maximo));
                // 2. Trava de gasto e confirmação.
                const key = a.chave_repeticao ?? 'mcp-sms-' + randomUUID();
                return lock(async () => {
                    const again = charged.has(key);
                    const gate = spendGate(price, a.confirmar, again);
                    if (gate)
                        return ok({ servico: a.servico, pais: a.pais ?? 73, ddd: a.ddd, faixa: a.faixa, preco_brl: price }, gate);
                    // 3. Compra. max_price_brl = o preço que o usuário viu e o limite de gasto cobriu.
                    const body = { service: a.servico, ddd: a.ddd, country: a.pais, tier: tierValue, line: a.linha, max_price_brl: price };
                    const res = await api.post('/sms-numbers', { ...body, idempotency_key: key }, { 'Idempotency-Key': key }, { retry: true, timeoutMs: 130_000 });
                    const replay = res.idempotent_replay === true || again;
                    if (!replay) {
                        addSpent(Number(res.data?.price_brl ?? price));
                        charged.add(key);
                    }
                    const number = res.data ?? res;
                    const head = replay ? MSG.replay : msg.spent(brl(Number(number.price_brl ?? price)), brl(left()));
                    return ok({ ...number, chave_repeticao: key }, `${head} ${MSG.next(number.id, key)}`);
                });
            });
            tool('sms_cancelar', { ...WRITE, destructiveHint: true }, { numero_id: id }, async ({ numero_id }) => ok(await api.post(`/sms-numbers/${numero_id}/cancel`).then((r) => r.data ?? r)));
        },
    };
}
