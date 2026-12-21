/**
 * Ferramentas do Número Virtual (só proxybox.com.br): número brasileiro que recebe o código do WhatsApp,
 * por 30, 90, 360 ou 720 dias (os planos e preços de agora vêm de numero_virtual_planos). Chamam
 * /api/v1/virtual-numbers com a mesma chave das outras ferramentas.
 *
 * Dinheiro (numero_virtual_comprar, numero_virtual_renovar): mesmas regras de comprar e renovar_proxy.
 * Consulta o preço antes, só cobra com confirmar=true, dentro do limite de gasto da sessão, e manda a
 * chave de repetição no cabeçalho (Idempotency-Key) e no corpo (idempotency_key), com o mesmo valor.
 * Em erro de rede ou 5xx a chamada é repetida sozinha com a mesma chave; 4xx nunca.
 */
import { z } from 'zod';
const PLAN_CODES = ['br-whatsapp-30d', 'br-whatsapp-90d', 'br-whatsapp-360d', 'br-whatsapp-720d'];
const STATUSES = ['pending', 'provisioning', 'active', 'expired', 'cancelled', 'failed'];
const DESC = {
    numero_virtual_planos: 'Número Virtual: planos à venda (30, 90, 360 ou 720 dias), preço de agora e se há número disponível. Com ddd, mostra o estoque daquele DDD. Também diz se a conta ainda precisa ser verificada no painel.',
    numero_virtual_listar: 'Número Virtual: lista os números da conta, com validade, renovação automática e os códigos já recebidos. Filtra por situação, plano, referência, telefone e vencimento.',
    numero_virtual_ver: 'Número Virtual: consulta um número e busca códigos novos do WhatsApp na hora. Use para ler o código depois de pedir o SMS no aplicativo.',
    numero_virtual_comprar: 'Compra Número Virtual com o saldo da carteira. Escolha o plano (30, 90, 360 ou 720 dias; sem plano, a ferramenta lista as opções e pergunta). Consulta o preço antes; só cobra com confirmar=true e dentro do limite de gasto. A conta precisa estar verificada no painel. Se a compra parar no meio, só os números entregues são cobrados.',
    numero_virtual_renovar: 'Renova um Número Virtual mantendo o mesmo número, com o saldo da carteira, pelo mesmo prazo ou por outro plano (30, 90, 360 ou 720 dias). Só cobra com confirmar=true e dentro do limite de gasto.',
    numero_virtual_trocar: 'Troca um Número Virtual por outro, sem custo, enquanto nenhum código chegou (cerca de 2 minutos depois da compra). O número antigo deixa de ser da conta: só com confirmar=true depois de o usuário aprovar.',
    numero_virtual_cancelar: 'Cancela um Número Virtual e devolve o valor da última cobrança para a carteira. Só funciona enquanto o número está na janela de cancelamento (can_cancel=true) e nenhum código chegou. O número deixa de ser da conta: só com confirmar=true depois de o usuário aprovar.',
    numero_virtual_renovacao_automatica: 'Liga ou desliga a renovação automática de um Número Virtual. Ela usa só o saldo da carteira.',
    numero_virtual_referencia: 'Grava (ou apaga) a referência de um Número Virtual: um texto seu de até 40 letras, como o id do cliente final. Aparece na lista e serve de filtro.',
    numero_virtual_aviso_email: 'Liga ou desliga o aviso por e-mail quando chega um código novo neste Número Virtual.',
    numero_virtual_webhook_ver: 'Aviso automático (webhook) da conta: mostra o endereço configurado, se está ativo, a última entrega e as falhas seguidas. Não mostra o segredo. É o mesmo aviso do Número Virtual, de pedidos, de proxies e de depósitos: um endereço só para a conta inteira. Se a conta é de revenda, use revenda_avisos_ver: mostra o mesmo endereço e também os grupos de avisos da revenda.',
    numero_virtual_webhook_salvar: 'Aviso automático (webhook) da conta: define o endereço https que recebe os avisos. Eventos do Número Virtual: code.received, number.ready, number.renewed, number.swapped, number.expired, number.cancelled, number.failed, number.refunded. Eventos de pedidos, proxies e depósitos: order.delivered, order.failed, order.canceled, proxy.expiring (3 dias antes), proxy.expired, proxy.replaced, deposit.paid e auto_renew.failed. Devolve o segredo que assina cada aviso, só desta vez: o usuário precisa guardá-lo. Se a conta é de revenda, use revenda_avisos_salvar para o endereço dos avisos da revenda (é o mesmo endereço, mas lá há grupos e confirmação).',
    numero_virtual_webhook_testar: 'Aviso automático (webhook) da conta: envia um aviso de teste ao endereço salvo e diz se ele respondeu.',
    numero_virtual_webhook_apagar: 'Aviso automático (webhook) da conta: apaga o aviso (a ProxyBox para de enviar avisos ao endereço, de Número Virtual, pedidos, proxies e depósitos). Só com confirmar=true.',
    numero_virtual_webhook_novo_segredo: 'Número Virtual: gira o segredo que assina os avisos. O segredo antigo deixa de valer e o novo aparece só nesta resposta. Só com confirmar=true.',
    numero_virtual_webhook_entregas: 'Aviso automático (webhook) da conta: lista os avisos enviados nos últimos 30 dias, com situação (pending, delivered, failed), número de tentativas e erro. Filtra por situação e tipo de aviso.',
    numero_virtual_webhook_reenviar: 'Aviso automático (webhook) da conta: reenvia uma entrega de aviso (use o id evt_… de numero_virtual_webhook_entregas).',
};
const DESC_ES = {
    numero_virtual_planos: 'Número Virtual: planes a la venta (30, 90, 360 o 720 días) con el precio de ahora en dólares (price_usd) y si hay número disponible. Con ddd, muestra el stock de ese DDD brasileño. Indica también si la cuenta aún debe verificarse en el panel.',
    numero_virtual_listar: 'Número Virtual: lista los números de la cuenta, con vencimiento, renovación automática y los códigos recibidos. Filtra por estado, plan, referencia, teléfono y vencimiento.',
    numero_virtual_ver: 'Número Virtual: consulta un número y busca códigos nuevos de WhatsApp al instante. Úsalo para leer el código después de pedir el SMS en la aplicación.',
    numero_virtual_comprar: 'Compra un Número Virtual brasileño con el saldo de la cuenta de proxybox.es. Elige el plan (30, 90, 360 o 720 días; sin plan, la herramienta lista las opciones y pregunta). En proxybox.es exige inicio_imediato=true (el usuario confirma que quiere recibir el número de inmediato), compra de 1 en 1, e-mail confirmado y saldo abierto. Cotiza antes; solo cobra con confirmar=true y dentro del límite de gasto (en dólares).',
    numero_virtual_renovar: 'Renueva un Número Virtual manteniendo el mismo número, con el saldo de la cuenta, por el mismo plazo o por otro plan. En proxybox.es exige inicio_imediato=true. Solo cobra con confirmar=true y dentro del límite de gasto (en dólares).',
    numero_virtual_trocar: 'Cambia un Número Virtual por otro, sin costo, mientras no haya llegado ningún código (unos 2 minutos tras la compra). El número anterior deja de ser de la cuenta: solo con confirmar=true tras la aprobación del usuario.',
    numero_virtual_cancelar: 'Cancela un Número Virtual y devuelve el valor del último cobro al saldo. Solo funciona dentro de la ventana de cancelación (can_cancel=true) y antes de que llegue un código. Solo con confirmar=true tras la aprobación del usuario.',
    numero_virtual_renovacao_automatica: 'Activa o desactiva la renovación automática de un Número Virtual (usa solo el saldo de la cuenta). En proxybox.es la API puede rechazar activarla.',
    numero_virtual_referencia: 'Guarda (o borra) la referencia de un Número Virtual: un texto tuyo de hasta 40 letras, como el id del cliente final.',
};
const P_ES = {
    ddd: 'DDD brasileño de dos dígitos, por ejemplo "11". Sin DDD, entrega el primer número disponible.',
    numero_id: 'Id del Número Virtual (campo id de numero_virtual_listar).',
    quantidade: 'En proxybox.es se compra de 1 en 1.',
    confirmar: 'true para cobrar o ejecutar de verdad. Sin esto, solo muestra lo que se haría.',
    ligar: 'true activa, false desactiva.',
    pagina: 'Página de la lista (por defecto 1).',
    plano: 'Código del plan, como en numero_virtual_planos (campo code): br-whatsapp-30d, br-whatsapp-90d, br-whatsapp-360d o br-whatsapp-720d.',
    plano_renovar: 'Plan de la renovación (mismos códigos). Sin él, renueva por el mismo plan del número.',
    plano_filtro: 'Solo los números de este plan.',
    status: 'Estado: pending, provisioning, active, expired, cancelled o failed.',
    referencia: 'Referencia tuya, hasta 40 letras (por ejemplo el id del cliente final).',
    referencia_filtro: 'Solo los números con esta referencia.',
    chave_repeticao: 'Solo para comprar A PROPÓSITO otra vez el mismo plan, DDD y cantidad (8 a 64 letras, números, guion, dos puntos o guion bajo): una clave nueva compra de nuevo. Sin ella, repetir la misma llamada se trata como repetición.',
    telefone: 'Solo el número con este teléfono (por ejemplo +5531998765432).',
    vence_antes: 'Solo los que vencen antes de esta fecha (por ejemplo 2026-12-31).',
    vence_depois: 'Solo los que vencen después de esta fecha (por ejemplo 2026-12-01).',
    por_pagina: 'Cuántos por página (hasta 100; por defecto 100).',
    inicio: 'true confirma que el usuario quiere recibir el número de inmediato (la API de proxybox.es lo exige). Pregunta al usuario antes de poner true.',
};
const MSG_ES = {
    verify: 'La cuenta aún no está verificada. El usuario debe verificarla en el panel antes de la primera compra. No se cobró nada.',
    unavailable: 'No hay número disponible ahora para este pedido. No se cobró nada. Prueba otro DDD, otro plan o sin DDD.',
    askPlan: 'Elige el plan antes de comprar: confirma con el usuario qué plazo quiere y vuelve a llamar con plano=<code>. No se cobró nada.',
    unknownPlan: (code) => `El plan "${code}" no está a la venta. Los planes de ahora están abajo; vuelve a llamar con uno de ellos. No se cobró nada.`,
    maxQuantity: (max) => `Cada compra acepta como máximo ${max} número(s). No se cobró nada.`,
    askStart: 'No se hizo nada. En proxybox.es hay que confirmar que el usuario quiere recibir el número de inmediato (cuenta como inicio del servicio). Pregunta al usuario y vuelve a llamar con inicio_imediato=true.',
    swapAsk: 'No se cambió nada. El cambio quita el número actual de la cuenta y entrega otro. Confirma con el usuario y vuelve a llamar con confirmar=true.',
    cancelAsk: 'No se canceló nada. La cancelación quita el número de la cuenta y devuelve el valor del último cobro al saldo. Confirma con el usuario y vuelve a llamar con confirmar=true.',
    cantCancel: 'Este número no se puede cancelar ahora: solo vale dentro de la ventana (mira cancel_available_at y cancel_until) y antes de que llegue un código. No se canceló nada.',
    cantRenew: 'Este número no se puede renovar ahora.',
    nothing: 'No se cobró nada.',
    replay: 'Esta compra ya se había hecho: es el mismo pedido, no se cobró de nuevo. Para comprar otra igual a propósito, repite con una chave_repeticao nueva.',
    partial: (requested, delivered, reason) => `La compra se detuvo${reason ? ` (${reason})` : ''}: pediste ${requested} y se entregaron ${delivered}. Solo se cobraron los entregados.`,
};
const P_PT = {
    ddd: 'DDD com dois dígitos, por exemplo "11". Sem DDD, entrega o primeiro número disponível.',
    numero_id: 'Id do Número Virtual (campo id de numero_virtual_listar).',
    quantidade: 'Quantos números comprar (padrão 1; o máximo por compra vem em max_quantity de numero_virtual_planos).',
    confirmar: 'true para cobrar ou executar de verdade. Sem isso, só mostra o que seria feito.',
    ligar: 'true liga, false desliga.',
    pagina: 'Página da lista (padrão 1).',
    plano: 'Código do plano, como em numero_virtual_planos (campo code): br-whatsapp-30d, br-whatsapp-90d, br-whatsapp-360d ou br-whatsapp-720d.',
    plano_renovar: 'Plano da renovação (mesmos códigos de numero_virtual_planos). Sem ele, renova pelo mesmo plano do número.',
    plano_filtro: 'Só os números deste plano (br-whatsapp-30d, -90d, -360d ou -720d).',
    status: 'Situação: pending, provisioning, active, expired, cancelled ou failed.',
    referencia: 'Referência sua, até 40 letras (por exemplo o id do cliente final).',
    referencia_filtro: 'Só os números com esta referência.',
    chave_repeticao: 'Só para comprar DE PROPÓSITO outra vez o mesmo plano, DDD e quantidade (8 a 64 letras, números, traço, dois-pontos ou sublinhado): uma chave nova compra de novo. Sem ela, repetir a mesma chamada é tratado como repetição e a API não cobra duas vezes.',
    telefone: 'Só o número com este telefone (por exemplo +5531998765432).',
    vence_antes: 'Só os que vencem antes desta data (por exemplo 2026-12-31).',
    vence_depois: 'Só os que vencem depois desta data (por exemplo 2026-12-01).',
    por_pagina: 'Quantos por página (até 100; padrão 100).',
    avisar: 'true para avisar por e-mail quando chegar código neste número.',
    endereco: 'Endereço https que vai receber os avisos (até 500 caracteres).',
    evento_id: 'Id da entrega, no formato evt_… (campo id de numero_virtual_webhook_entregas).',
    entrega_status: 'Situação da entrega: pending, delivered ou failed.',
    entrega_evento: 'Tipo do aviso, por exemplo code.received, number.ready, number.renewed, number.failed, order.delivered, order.failed, order.canceled, proxy.expiring, proxy.expired, proxy.replaced, deposit.paid ou auto_renew.failed.',
};
const MSG_PT = {
    verify: 'A conta ainda não foi verificada. O usuário precisa enviar documento e selfie em https://proxybox.com.br/app/verificar-conta antes da primeira compra. Nada foi cobrado.',
    unavailable: 'Não há número disponível agora para esse pedido. Nada foi cobrado. Tente outro DDD, outro plano ou sem DDD.',
    askPlan: 'Escolha o plano antes de comprar: confirme com o usuário qual prazo ele quer e chame de novo com plano=<code>. Nada foi cobrado.',
    unknownPlan: (code) => `O plano "${code}" não está à venda. Os planos de agora estão abaixo; chame de novo com um deles. Nada foi cobrado.`,
    maxQuantity: (max) => `Cada compra aceita no máximo ${max} número(s). Nada foi cobrado.`,
    swapAsk: 'Nada foi trocado. A troca tira o número atual da conta e entrega outro. Confirme com o usuário e chame de novo com confirmar=true.',
    cancelAsk: 'Nada foi cancelado. O cancelamento tira o número da conta e devolve o valor da última cobrança para a carteira. Confirme com o usuário e chame de novo com confirmar=true.',
    cantCancel: 'Este número não pode ser cancelado agora: o cancelamento só vale dentro da janela (veja cancel_available_at e cancel_until) e antes de qualquer código chegar. Nada foi cancelado.',
    cantRenew: 'Este número não pode ser renovado agora.',
    secretOnce: 'Guarde o segredo (campo secret) agora: ele aparece só nesta resposta e assina cada aviso (cabeçalho X-ProxyBox-Signature: sha256=HMAC-SHA256 do corpo). Para ver outro, gire com numero_virtual_webhook_novo_segredo.',
    noWebhook: 'Nenhum aviso automático configurado. Use numero_virtual_webhook_salvar.',
    webhookAsk: (what) => `Nada foi feito. ${what} Confirme com o usuário e chame de novo com confirmar=true.`,
    webhookTestFailed: 'O endereço não respondeu ao aviso de teste (ou não há endereço salvo).',
    nothing: 'Nada foi cobrado.',
    replay: 'Esta compra já tinha sido feita: é o mesmo pedido, nada foi cobrado de novo. Para comprar outra igual de propósito, repita com chave_repeticao nova.',
    partial: (requested, delivered, reason) => `A compra parou no meio${reason ? ` (${reason})` : ''}: você pediu ${requested} e foram entregues ${delivered}. Só os entregues foram cobrados.`,
};
const brlMoney = (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
export function registerVirtualNumberTools(h) {
    const { server, api, ok, fail, explain, registered, READ, WRITE, MONEY, brl, left, charged, idempotencyKey, lock, spendGate, addSpent, msg } = h;
    const ApiError = h.ApiError;
    /** proxybox.es: preço em dólar, compra de 1 em 1 e início imediato confirmado (a API exige). */
    const es = h.site === 'es';
    const D = es ? DESC_ES : DESC;
    const P = es ? { ...P_PT, ...P_ES } : P_PT;
    const MSG = es ? { ...MSG_PT, ...MSG_ES } : MSG_PT;
    const priceOf = (plan) => Number((es ? plan.price_usd : plan.price_brl) ?? 0);
    const tool = (name, annotations, shape, run) => {
        server.registerTool(name, { description: D[name], inputSchema: shape, annotations }, (async (args) => {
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
    const ddd = z.string().regex(/^[1-9][0-9]$/).optional().describe(P.ddd);
    const confirmar = z.boolean().optional().describe(P.confirmar);
    const planCode = z.enum(PLAN_CODES);
    const catalog = async (d) => (await api.get('/virtual-numbers/catalog', { ddd: d })).data;
    const pickPlan = (cat, code) => (cat.plans ?? []).find((pl) => pl.code === code) ?? null;
    /** Resumo do que sobrou na carteira, quando a API informa. */
    const wallet = (res) => (!es && res?.meta?.wallet_balance_brl != null ? ` Saldo da carteira: ${brlMoney(res.meta.wallet_balance_brl)}.` : '');
    return {
        read() {
            tool('numero_virtual_planos', READ, { ddd }, async ({ ddd: d }) => ok(await catalog(d)));
            tool('numero_virtual_listar', READ, {
                status: z.enum(STATUSES).optional().describe(P.status),
                plano: planCode.optional().describe(P.plano_filtro),
                referencia: z.string().max(40).optional().describe(P.referencia_filtro),
                telefone: z.string().max(30).optional().describe(P.telefone),
                vence_antes: z.string().max(40).optional().describe(P.vence_antes),
                vence_depois: z.string().max(40).optional().describe(P.vence_depois),
                por_pagina: z.number().int().min(1).max(100).optional().describe(P.por_pagina),
                pagina: z.number().int().min(1).optional().describe(P.pagina),
            }, async (a) => ok(await api.get('/virtual-numbers', {
                status: a.status,
                plan_code: a.plano,
                label: a.referencia,
                phone: a.telefone,
                expires_before: a.vence_antes,
                expires_after: a.vence_depois,
                per_page: a.por_pagina ?? 100,
                page: a.pagina,
            })));
            tool('numero_virtual_ver', READ, { numero_id: id }, async ({ numero_id }) => ok((await api.get(`/virtual-numbers/${numero_id}`)).data));
            if (!es) {
                tool('numero_virtual_webhook_ver', READ, {}, async () => {
                    const res = await api.get('/virtual-numbers/webhook');
                    return res.data ? ok(res.data) : ok(res, MSG.noWebhook);
                });
                tool('numero_virtual_webhook_entregas', READ, {
                    status: z.enum(['pending', 'delivered', 'failed']).optional().describe(P.entrega_status),
                    evento: z.string().max(60).optional().describe(P.entrega_evento),
                    por_pagina: z.number().int().min(1).max(100).optional().describe(P.por_pagina),
                }, async ({ status, evento, por_pagina }) => ok(await api.get('/virtual-numbers/webhook/deliveries', { status, event: evento, per_page: por_pagina })));
            }
        },
        write() {
            tool('numero_virtual_comprar', MONEY, {
                plano: planCode.optional().describe(P.plano),
                ddd,
                quantidade: z.number().int().min(1).max(100).default(1).describe(P.quantidade),
                referencia: z.string().max(40).optional().describe(P.referencia),
                ...(es ? {} : { avisar_codigo_por_email: z.boolean().optional().describe(P.avisar) }),
                ...(es ? { inicio_imediato: z.boolean().optional().describe(P.inicio) } : {}),
                chave_repeticao: z.string().regex(/^[A-Za-z0-9:_-]{8,64}$/).optional().describe(P.chave_repeticao),
                confirmar,
            }, async ({ plano, ddd: d, quantidade, referencia, avisar_codigo_por_email, inicio_imediato, chave_repeticao, confirmar }) => {
                const cat = await catalog(d);
                if (cat.verification_required)
                    return ok(cat, MSG.verify);
                if (!plano)
                    return ok(cat, MSG.askPlan);
                const plan = pickPlan(cat, plano);
                if (!plan)
                    return ok(cat, MSG.unknownPlan(plano));
                if (plan.available === false || (d && plan.stock_for_ddd === 0))
                    return ok(cat, MSG.unavailable);
                if (cat.max_quantity && quantidade > cat.max_quantity)
                    return ok(cat, MSG.maxQuantity(cat.max_quantity));
                if (es && inicio_imediato !== true)
                    return ok({ plano: plan }, MSG.askStart);
                // proxybox.es: compra de 1 em 1 e preço em dólar (price_usd).
                const qty = es ? 1 : quantidade;
                const unit = priceOf(plan);
                const total = unit * qty;
                const body = { plan_code: plan.code, ddd: d, quantity: qty, label: referencia, notify_codes: avisar_codigo_por_email, ...(es ? { immediate_start: true } : {}) };
                const key = idempotencyKey('virtual-number', body, chave_repeticao);
                return lock(async () => {
                    const again = charged.has(key);
                    const gate = spendGate(total, confirmar, again);
                    if (gate)
                        return ok({ plano: plan, quantidade: qty, ...(es ? { total_usd: total } : { total_brl: total }) }, gate);
                    const res = await api.post('/virtual-numbers', { ...body, idempotency_key: key }, { 'Idempotency-Key': key }, { retry: true });
                    const delivered = Number(res.meta?.delivered ?? (res.data ?? []).length);
                    // No .es a cobrança é contada em dólar (price_usd); charged_brl vem em reais e não serve ao limite.
                    const paid = es ? unit * delivered : Number(res.meta?.charged_brl ?? unit * delivered);
                    if (delivered > 0 || paid > 0) {
                        if (!again)
                            addSpent(paid);
                        charged.add(key);
                    }
                    if (again)
                        return ok(res, MSG.replay);
                    const requested = Number(res.meta?.requested ?? qty);
                    const stopped = res.meta?.stopped_reason || delivered < requested;
                    const lines = [es && quantidade > 1 ? 'No .es cada compra é de 1 número; repita a compra para ter mais. / En .es cada compra es de 1 número; repite la compra para tener más.' : '', stopped ? MSG.partial(requested, delivered, res.meta?.stopped_reason) : '', delivered > 0 || paid > 0 ? msg.spent(brl(paid), brl(left())) + wallet(res) : MSG.nothing];
                    return ok(res, lines.filter(Boolean).join(' '));
                });
            });
            tool('numero_virtual_renovar', MONEY, { numero_id: id, plano: planCode.optional().describe(P.plano_renovar), ...(es ? { inicio_imediato: z.boolean().optional().describe(P.inicio) } : {}), confirmar }, async ({ numero_id, plano, inicio_imediato, confirmar }) => {
                const number = (await api.get(`/virtual-numbers/${numero_id}`)).data;
                if (number.can_renew === false)
                    return ok(number, MSG.cantRenew);
                const cat = await catalog();
                const code = plano ?? number.plan_code;
                const plan = pickPlan(cat, code);
                if (!plan)
                    return ok(cat, code === number.plan_code ? MSG.cantRenew : MSG.unknownPlan(code));
                if (es && inicio_imediato !== true)
                    return ok({ numero: number, plano: plan }, MSG.askStart);
                const total = priceOf(plan);
                // A validade atual entra na chave: renovar de novo no mês seguinte é outra cobrança, repetir a mesma chamada não.
                const key = idempotencyKey('virtual-number-renew', { numero_id, expires_at: number.expires_at, plan_code: code });
                return lock(async () => {
                    const gate = spendGate(total, confirmar, charged.has(key));
                    if (gate)
                        return ok({ numero: number, plano: plan, ...(es ? { total_usd: total } : { total_brl: total }) }, gate);
                    if (charged.has(key))
                        return ok(number, msg.replay);
                    const body = { idempotency_key: key, ...(es ? { immediate_start: true } : {}) };
                    if (plano)
                        body.plan_code = plano;
                    const res = await api.post(`/virtual-numbers/${numero_id}/renew`, body, { 'Idempotency-Key': key }, { retry: true });
                    addSpent(total);
                    charged.add(key);
                    return ok(res.data ?? res, msg.spent(brl(total), brl(left())) + wallet(res));
                });
            });
            tool('numero_virtual_trocar', { ...WRITE, destructiveHint: true }, { numero_id: id, confirmar }, async ({ numero_id, confirmar }) => {
                if (!confirmar)
                    return ok((await api.get(`/virtual-numbers/${numero_id}`)).data, MSG.swapAsk);
                return ok((await api.post(`/virtual-numbers/${numero_id}/swap`)).data);
            });
            tool('numero_virtual_cancelar', { ...WRITE, destructiveHint: true }, { numero_id: id, confirmar }, async ({ numero_id, confirmar }) => {
                const number = (await api.get(`/virtual-numbers/${numero_id}`)).data;
                if (number.can_cancel !== true)
                    return ok(number, MSG.cantCancel);
                if (!confirmar)
                    return ok(number, MSG.cancelAsk);
                const res = await api.post(`/virtual-numbers/${numero_id}/cancel`);
                const refunded = res.meta?.refunded_brl;
                if (es)
                    return ok(res.data ?? res, 'Cancelado. El valor del último cobro vuelve al saldo de la cuenta.');
                return ok(res.data ?? res, refunded != null ? `Cancelado. Devolvido para a carteira: ${brlMoney(refunded)}.${wallet(res)}` : 'Cancelado. O valor da última cobrança volta para a carteira.');
            });
            tool('numero_virtual_renovacao_automatica', WRITE, { numero_id: id, ligar: z.boolean().describe(P.ligar) }, async ({ numero_id, ligar }) => ok((await api.post(`/virtual-numbers/${numero_id}/auto-renew`, { on: ligar })).data));
            tool('numero_virtual_referencia', WRITE, { numero_id: id, referencia: z.string().max(40).optional().describe(P.referencia + ' Vazio apaga.') }, async ({ numero_id, referencia }) => ok((await api.post(`/virtual-numbers/${numero_id}/label`, { label: referencia ? referencia : null })).data));
            if (!es) {
                tool('numero_virtual_aviso_email', WRITE, { numero_id: id, ligar: z.boolean().describe(P.ligar) }, async ({ numero_id, ligar }) => ok((await api.post(`/virtual-numbers/${numero_id}/notify-codes`, { on: ligar })).data));
                tool('numero_virtual_webhook_salvar', WRITE, { endereco: z.string().url().max(500).refine((u) => u.startsWith('https://'), 'O endereço precisa começar com https://').describe(P.endereco) }, async ({ endereco }) => {
                    const res = await api.put('/virtual-numbers/webhook', { url: endereco });
                    return ok(res.data ?? res, res.data?.secret ? MSG.secretOnce : undefined);
                });
                tool('numero_virtual_webhook_testar', WRITE, {}, async () => {
                    try {
                        return ok((await api.post('/virtual-numbers/webhook/test')).data);
                    }
                    catch (e) {
                        // 422 aqui é o resultado do teste (o endereço não respondeu), não falha da ferramenta.
                        if (e instanceof ApiError && e.status === 422)
                            return ok(e.body?.data ?? e.body, MSG.webhookTestFailed + (e.message ? ` ${e.message}` : ''));
                        throw e;
                    }
                });
                tool('numero_virtual_webhook_apagar', { ...WRITE, destructiveHint: true }, { confirmar }, async ({ confirmar }) => {
                    if (!confirmar)
                        return ok((await api.get('/virtual-numbers/webhook')).data ?? null, MSG.webhookAsk('Apagar o aviso automático faz a ProxyBox parar de enviar avisos ao endereço salvo.'));
                    return ok((await api.delete('/virtual-numbers/webhook')).data ?? {});
                });
                tool('numero_virtual_webhook_novo_segredo', { ...WRITE, destructiveHint: true }, { confirmar }, async ({ confirmar }) => {
                    if (!confirmar)
                        return ok({}, MSG.webhookAsk('Girar o segredo invalida o atual: quem confere a assinatura dos avisos precisa trocar para o novo.'));
                    const res = await api.post('/virtual-numbers/webhook/rotate-secret');
                    return ok(res.data ?? res, MSG.secretOnce);
                });
                tool('numero_virtual_webhook_reenviar', WRITE, { evento_id: z.string().regex(/^evt_[A-Za-z0-9]+$/).describe(P.evento_id) }, async ({ evento_id }) => ok((await api.post(`/virtual-numbers/webhook/deliveries/${encodeURIComponent(evento_id)}/retry`)).data));
            }
        },
    };
}
