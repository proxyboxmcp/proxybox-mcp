/**
 * Instâncias de WhatsApp pela API de CONTA (só proxybox.com.br): criar, listar, ver, cancelar e trocar a chave de
 * uma instância sem abrir o painel. Usa a mesma chave de API da conta (PROXYBOX_TOKEN) das outras ferramentas, em
 * /api/v1/whatsapp/instances. Não confundir com as ferramentas whatsapp_*, que falam com UMA instância e usam a
 * chave da instância (PROXYBOX_WHATSAPP_KEY).
 *
 * Dinheiro (instancia_whatsapp_criar nos planos with_ip e byoip): a API NÃO informa o preço antes de comprar
 * (ele depende de quantas instâncias a conta já tem e do lugar do IP; aparece no painel, na tela da API de WhatsApp).
 * Por isso o plano pago só roda com confirmar=true, com PROXYBOX_LIMITE_GASTO maior que zero e com
 * preco_maximo_brl, o valor que o usuário viu no painel. O que foi realmente cobrado vem na resposta e é somado ao
 * gasto da sessão; se passar do preço máximo informado, o assistente avisa. A chave de repetição vai no cabeçalho
 * (Idempotency-Key) e no corpo (idempotency_key); em erro de rede ou 5xx repete com a mesma chave.
 */
import { z } from 'zod';
const PLANS = ['with_ip', 'byoip', 'sandbox'];
const DESC = {
    instancia_whatsapp_listar: 'API de WhatsApp (conta): lista as instâncias de WhatsApp da conta (nome, plano, situação, validade e número conectado). Filtra por situação. Não mostra a chave de nenhuma instância.',
    instancia_whatsapp_ver: 'API de WhatsApp (conta): consulta uma instância pelo id. Não mostra a chave da instância.',
    instancia_whatsapp_criar: 'API de WhatsApp (conta): cria uma instância. Planos: with_ip (IP brasileiro dedicado nosso; pode pedir o lugar em lugar), byoip (você traz o seu IP: informe proxy_id de um IP ISP ativo da conta que ainda não esteja em outra instância) e sandbox (teste grátis, um por conta). Cada instância paga vale 30 dias, sai do saldo da carteira na hora, uma vez, e o valor depende de quantas instâncias a conta já tem; a API não informa o preço antes. Por isso os planos pagos só rodam com confirmar=true, com limite de gasto configurado e com preco_maximo_brl, o valor que o usuário viu no painel (tela da API de WhatsApp). O teto vale pelo valor informado: se for menor que o preço real, a cobrança acontece mesmo assim e o aviso vem depois. Até 10 instâncias por conta. A chave da instância aparece só na resposta: o usuário precisa guardá-la na hora. Depois, conecte a um número com whatsapp_instance_qr ou whatsapp_instance_pair_code. Em beta.',
    instancia_whatsapp_cancelar: 'API de WhatsApp (conta): cancela uma instância. Encerra na hora e NÃO devolve o valor pago. Só com confirmar=true depois de o usuário aprovar.',
    instancia_whatsapp_nova_chave: 'API de WhatsApp (conta): gera uma chave nova para a instância. A chave antiga deixa de valer na hora (tudo que a usa para de funcionar) e a nova aparece só nesta resposta. Só com confirmar=true depois de o usuário aprovar.',
};
const P = {
    instancia_id: 'Id da instância (campo id de instancia_whatsapp_listar).',
    status: 'Filtro por situação da instância (por exemplo provisioning, active, canceled).',
    plano: 'with_ip (IP brasileiro dedicado nosso), byoip (você traz o IP) ou sandbox (teste grátis, um por conta).',
    chave_repeticao: 'Só para criar DE PROPÓSITO outra instância idêntica (8 a 64 letras, números, traço, dois-pontos ou sublinhado): uma chave nova cria e cobra de novo. Sem ela, repetir a mesma chamada é tratado como repetição e a API não cobra duas vezes.',
    nome: 'Nome da instância, por exemplo o nome do seu cliente final.',
    lugar: 'Lugar do IP dedicado, só no plano with_ip (br é o padrão).',
    proxy_id: 'Só no plano byoip: id de um IP ISP ativo da conta que ainda não esteja em outra instância.',
    preco_maximo: 'Só nos planos pagos: o valor, em reais, que o usuário viu no painel para esta instância. É o máximo que o assistente aceita gastar.',
    confirmar: 'true para criar, cobrar ou executar de verdade. Sem isso, só mostra o que seria feito.',
};
const MSG = {
    askSandbox: 'Nada foi criado. O plano sandbox é grátis (um por conta). Confirme com o usuário e chame de novo com confirmar=true.',
    askPaid: 'Nada foi criado nem cobrado. Este plano é pago (30 dias, sai do saldo da carteira) e a API não informa o preço antes: peça ao usuário o valor que ele vê no painel (tela da API de WhatsApp) e chame de novo com confirmar=true e preco_maximo_brl.',
    needMax: 'Nada foi criado nem cobrado. Para plano pago, informe preco_maximo_brl: o valor que o usuário viu no painel. Sem ele o assistente não consegue respeitar o limite de gasto.',
    badCombo: (what) => `Nada foi criado nem cobrado. ${what}`,
    keyOnce: 'Guarde a chave da instância (api_key) agora: ela aparece só nesta resposta; se perder, use instancia_whatsapp_nova_chave. Falta conectar a instância a um número: use whatsapp_instance_qr ou whatsapp_instance_pair_code com essa chave.',
    keyOnce2: 'A chave nova (api_key) aparece só nesta resposta: guarde agora. A antiga já não vale.',
    above: (paid, max) => `ATENÇÃO: o valor cobrado (R$ ${Number(paid).toFixed(2).replace('.', ',')}) passou do preço máximo informado (R$ ${Number(max).toFixed(2).replace('.', ',')}). Avise o usuário.`,
    cancelAsk: 'Nada foi cancelado. Cancelar encerra a instância na hora e NÃO devolve o valor pago. Confirme com o usuário e chame de novo com confirmar=true.',
    rotateAsk: 'Nada foi trocado. A chave antiga deixa de valer na hora e tudo que a usa para de funcionar. Confirme com o usuário e chame de novo com confirmar=true.',
    replay: 'Esta instância já tinha sido criada com esta mesma chamada: é a mesma, nada foi cobrado de novo. Para criar outra igual de propósito, repita com chave_repeticao nova.',
};
export function registerAccountWhatsappTools(h) {
    const { server, api, ok, explain, registered, READ, WRITE, MONEY, brl, left, charged, idempotencyKey, lock, spendGate, addSpent, msg } = h;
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
    const id = z.number().int().positive().describe(P.instancia_id);
    const confirmar = z.boolean().optional().describe(P.confirmar);
    const money = (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
    return {
        read() {
            tool('instancia_whatsapp_listar', READ, { status: z.string().max(40).optional().describe(P.status) }, async ({ status }) => ok(await api.get('/whatsapp/instances', { status })));
            tool('instancia_whatsapp_ver', READ, { instancia_id: id }, async ({ instancia_id }) => ok((await api.get(`/whatsapp/instances/${instancia_id}`)).data));
        },
        write() {
            tool('instancia_whatsapp_criar', MONEY, {
                plano: z.enum(PLANS).describe(P.plano),
                nome: z.string().min(1).max(80).optional().describe(P.nome),
                lugar: z.string().min(1).max(40).optional().describe(P.lugar),
                proxy_id: z.number().int().positive().optional().describe(P.proxy_id),
                preco_maximo_brl: z.number().positive().optional().describe(P.preco_maximo),
                chave_repeticao: z.string().regex(/^[A-Za-z0-9:_-]{8,64}$/).optional().describe(P.chave_repeticao),
                confirmar,
            }, async ({ plano, nome, lugar, proxy_id, preco_maximo_brl, chave_repeticao, confirmar }) => {
                if (lugar && plano !== 'with_ip')
                    return ok({}, MSG.badCombo('O lugar do IP só vale no plano with_ip.'));
                if (proxy_id && plano !== 'byoip')
                    return ok({}, MSG.badCombo('O proxy_id só vale no plano byoip.'));
                if (plano === 'byoip' && !proxy_id)
                    return ok({}, MSG.badCombo('O plano byoip pede proxy_id: o id de um IP ISP ativo da conta.'));
                const paid = plano !== 'sandbox';
                const body = { plan: plano, name: nome, location: lugar, proxy_id };
                const key = idempotencyKey('wa-instance', body, chave_repeticao);
                const again = charged.has(key);
                if (!again && !confirmar)
                    return ok({ plano, nome, lugar, proxy_id }, paid ? MSG.askPaid : MSG.askSandbox);
                if (!again && paid && preco_maximo_brl == null)
                    return ok({ plano }, MSG.needMax);
                return lock(async () => {
                    if (!charged.has(key) && paid) {
                        const gate = spendGate(preco_maximo_brl, true);
                        if (gate)
                            return ok({ plano, preco_maximo_brl }, gate);
                    }
                    const replay = charged.has(key);
                    const res = await api.post('/whatsapp/instances', { ...body, idempotency_key: key }, { 'Idempotency-Key': key }, { retry: true });
                    const instance = res.data ?? res;
                    const notice = [];
                    if (replay) {
                        notice.push(MSG.replay);
                    }
                    else {
                        charged.add(key);
                        if (paid) {
                            // O valor cobrado vem no bloco "order" da resposta; se faltar, conta o preço máximo (o lado seguro).
                            const reported = Number(res.order?.amount_brl ?? instance.order?.amount_brl);
                            const real = Number.isFinite(reported) && reported > 0 ? reported : preco_maximo_brl;
                            addSpent(real);
                            notice.push(msg.spent(brl(real), brl(left())));
                            if (preco_maximo_brl != null && real > preco_maximo_brl + 0.005)
                                notice.push(MSG.above(real, preco_maximo_brl));
                        }
                    }
                    if (instance.api_key)
                        notice.push(MSG.keyOnce);
                    return ok(res, notice.join(' '));
                });
            });
            tool('instancia_whatsapp_cancelar', { ...WRITE, destructiveHint: true }, { instancia_id: id, confirmar }, async ({ instancia_id, confirmar }) => {
                if (!confirmar)
                    return ok((await api.get(`/whatsapp/instances/${instancia_id}`)).data, MSG.cancelAsk);
                return ok((await api.delete(`/whatsapp/instances/${instancia_id}`)).data ?? {});
            });
            tool('instancia_whatsapp_nova_chave', { ...WRITE, destructiveHint: true }, { instancia_id: id, confirmar }, async ({ instancia_id, confirmar }) => {
                if (!confirmar)
                    return ok((await api.get(`/whatsapp/instances/${instancia_id}`)).data, MSG.rotateAsk);
                const res = await api.post(`/whatsapp/instances/${instancia_id}/rotate-key`);
                return ok(res.data ?? res, MSG.keyOnce2);
            });
        },
    };
}
