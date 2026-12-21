/**
 * Títulos legíveis das ferramentas (0.8.0). O MCP mostra o título no lugar do nome técnico em quem já suporta
 * (o nome continua sendo o identificador). Aplicado por withTitles(), sem mexer em cada registro.
 * As ferramentas whatsapp_* ganham o título montado pelas palavras do nome.
 */
const PT = {
    catalogo: 'Ver catálogo de planos', cotar: 'Cotar preço', listar_proxies: 'Listar meus proxies', ver_proxy: 'Ver um proxy (com senha)', saldo: 'Ver saldo da carteira',
    ver_deposito: 'Conferir um depósito Pix', extrato_carteira: 'Extrato da carteira', listar_pedidos: 'Listar pedidos', ver_pedido: 'Ver um pedido', situacao_troca: 'Situação da troca de IP',
    listar_numeros_sms: 'Listar números SMS', exportar_proxy: 'Exportar proxy para uma ferramenta', configurar_navegador: 'Configurar proxy no navegador/código',
    testar_proxy: 'Testar um proxy', pedir_troca_ip: 'Pedir troca de IP (falha técnica)', renovar_proxy: 'Renovar proxy', renovacao_automatica: 'Renovação automática do proxy',
    cancelar_renovacao: 'Cancelar renovação do proxy', comprar: 'Comprar proxy', gerar_pix: 'Gerar Pix para colocar saldo', carteira_renovacao_automatica: 'Renovação automática pelo saldo (conta toda)',
    renomear_proxy: 'Renomear proxy', cancelar_pedido: 'Cancelar pedido não pago',
    numero_virtual_planos: 'Número Virtual: planos e estoque', numero_virtual_listar: 'Número Virtual: listar meus números', numero_virtual_ver: 'Número Virtual: ver número e códigos',
    numero_virtual_comprar: 'Número Virtual: comprar', numero_virtual_renovar: 'Número Virtual: renovar', numero_virtual_trocar: 'Número Virtual: trocar de número',
    numero_virtual_cancelar: 'Número Virtual: cancelar com devolução', numero_virtual_renovacao_automatica: 'Número Virtual: renovação automática', numero_virtual_referencia: 'Número Virtual: gravar referência',
    numero_virtual_aviso_email: 'Número Virtual: aviso do código por e-mail', numero_virtual_webhook_ver: 'Aviso automático (webhook): ver', numero_virtual_webhook_salvar: 'Aviso automático (webhook): salvar endereço',
    numero_virtual_webhook_testar: 'Aviso automático (webhook): testar', numero_virtual_webhook_apagar: 'Aviso automático (webhook): apagar', numero_virtual_webhook_novo_segredo: 'Aviso automático (webhook): novo segredo',
    numero_virtual_webhook_entregas: 'Aviso automático (webhook): entregas', numero_virtual_webhook_reenviar: 'Aviso automático (webhook): reenviar entrega',
    sms_servicos: 'SMS avulso: serviços e preços', sms_paises: 'SMS avulso: países', sms_faixas: 'SMS avulso: faixas de preço', sms_comprar: 'SMS avulso: comprar número', sms_ver: 'SMS avulso: ver número e código', sms_cancelar: 'SMS avulso: cancelar',
    instancia_whatsapp_listar: 'WhatsApp (conta): listar instâncias', instancia_whatsapp_ver: 'WhatsApp (conta): ver instância', instancia_whatsapp_criar: 'WhatsApp (conta): criar instância',
    instancia_whatsapp_cancelar: 'WhatsApp (conta): cancelar instância', instancia_whatsapp_nova_chave: 'WhatsApp (conta): trocar chave da instância',
    testar_varios_proxies: 'Testar vários proxies', exportar_proxies_em_lote: 'Exportar proxies em lote', checar_site_pelo_proxy: 'Checar se um site abre pelo proxy', abrir_pagina_pelo_proxy: 'Abrir uma página pelo proxy',
    buscar_ajuda: 'Buscar na ajuda da ProxyBox', como_comecar: 'Como começar', situacao_da_chave: 'Situação da chave de API',
    revenda_resumo: 'Revenda: situação da conta', revenda_precos: 'Revenda: preços de atacado e margem', revenda_clientes: 'Revenda: listar clientes', revenda_ver_cliente: 'Revenda: ver um cliente',
    revenda_extrato: 'Revenda: extrato da carteira', revenda_convidar_cliente: 'Revenda: convidar cliente', revenda_acao_cliente: 'Revenda: pausar, reativar ou remover cliente',
    revenda_ativar_agentes: 'Revenda: ativar Agentes de IA', revenda_acao_agentes: 'Revenda: gerir Agentes de IA do cliente', revenda_renovacao_agentes: 'Revenda: renovação automática dos Agentes',
    revenda_recarregar_ia: 'Revenda: recarregar a IA do cliente',
    revenda_proxies: 'Revenda: proxies que posso entregar', revenda_entregas: 'Revenda: entregas de proxy', revenda_entregar_proxy: 'Revenda: entregar proxy a um cliente', revenda_editar_entrega: 'Revenda: editar entrega de proxy',
    revenda_catalogo: 'Revenda: catálogo de serviços', revenda_salvar_catalogo: 'Revenda: ligar, desligar e dar preço a um serviço', revenda_servicos_cliente: 'Revenda: serviços de um cliente',
    revenda_definir_servicos_cliente: 'Revenda: ligar e desligar serviços de um cliente', revenda_pedidos: 'Revenda: pedidos dos clientes', revenda_responder_pedido: 'Revenda: aprovar ou recusar um pedido',
    revenda_marca: 'Revenda: ver a marca', revenda_alterar_marca: 'Revenda: mudar a marca',
    revenda_simular_renovacao: 'Revenda: simular renovar Agentes agora', revenda_renovar_agentes_agora: 'Revenda: renovar Agentes agora (cobra)', revenda_simular_troca_plano: 'Revenda: simular troca de plano dos Agentes', revenda_trocar_plano_agentes: 'Revenda: trocar o plano dos Agentes',
    revenda_whatsapp_cliente: 'Revenda: WhatsApp do cliente', revenda_ia_propria: 'Revenda: a minha IA própria', revenda_numeros: 'Revenda: números virtuais', revenda_entregar_numero: 'Revenda: entregar número a um cliente', revenda_retirar_numero: 'Revenda: retirar número do cliente',
    revenda_avisos_ver: 'Revenda: ver os avisos (webhook)', revenda_avisos_salvar: 'Revenda: salvar o endereço dos avisos', revenda_avisos_apagar: 'Revenda: apagar o endereço dos avisos', revenda_avisos_testar: 'Revenda: testar os avisos',
    revenda_avisos_trocar_segredo: 'Revenda: trocar o segredo dos avisos', revenda_avisos_grupos: 'Revenda: ligar e desligar grupos de avisos', revenda_avisos_envios: 'Revenda: envios dos avisos', revenda_avisos_reenviar: 'Revenda: reenviar um aviso',
    revenda_retirar_entrega: 'Revenda: retirar proxy do cliente', revenda_preco_agentes: 'Revenda: preço que cobro pelos Agentes', revenda_consumo: 'Revenda: consumo e margem do mês', revenda_vencimentos: 'Revenda: o que vence e se a carteira cobre',
};
const ES = {
    catalogo: 'Ver catálogo de planes', cotar: 'Cotizar precio', listar_proxies: 'Listar mis proxies', ver_proxy: 'Ver un proxy (con contraseña)', saldo: 'Ver saldo',
    ver_deposito: 'Consultar un depósito', extrato_carteira: 'Extracto de la cuenta', listar_pedidos: 'Listar pedidos', ver_pedido: 'Ver un pedido', situacao_troca: 'Estado del cambio de IP',
    listar_numeros_sms: 'Listar números SMS', exportar_proxy: 'Exportar proxy a una herramienta', configurar_navegador: 'Configurar proxy en navegador/código',
    testar_proxy: 'Probar un proxy', pedir_troca_ip: 'Pedir cambio de IP (fallo técnico)', renovar_proxy: 'Renovar proxy (enlace de pago)', renovacao_automatica: 'Renovación automática',
    cancelar_renovacao: 'Cancelar renovación del proxy', comprar: 'Comprar proxy (enlace de pago)', gerar_pix: 'Pix (solo proxybox.com.br)', carteira_renovacao_automatica: 'Desactivar renovación automática con saldo',
    renomear_proxy: 'Renombrar proxy', cancelar_pedido: 'Cancelar pedido no pagado',
    testar_varios_proxies: 'Probar varios proxies', exportar_proxies_em_lote: 'Exportar proxies en lote', checar_site_pelo_proxy: 'Comprobar si un sitio abre por el proxy', abrir_pagina_pelo_proxy: 'Abrir una página por el proxy',
    buscar_ajuda: 'Buscar en la ayuda de ProxyBox', como_comecar: 'Cómo empezar', situacao_da_chave: 'Estado de la clave de API',
};
const WA_PT = {
    send: 'enviar', text: 'texto', image: 'imagem', video: 'vídeo', audio: 'áudio', document: 'documento', location: 'localização', contact: 'contato', contacts: 'contatos', poll: 'enquete', sticker: 'figurinha', link: 'link',
    forward: 'encaminhar', interactive: 'botões', event: 'evento', events: 'avisos', pix: 'Pix', group: 'grupo', groups: 'grupos', chat: 'conversa', chats: 'conversas', message: 'mensagem', messages: 'mensagens', instance: 'instância',
    settings: 'ajustes', get: 'ver', set: 'salvar', list: 'listar', create: 'criar', delete: 'apagar', update: 'atualizar', info: 'informações', qr: 'QR', pair: 'pareamento', code: 'código', restart: 'reiniciar', logout: 'desconectar',
    status: 'status', story: 'status', label: 'etiqueta', labels: 'etiquetas', schedule: 'agendamento', approvals: 'aprovações', integrations: 'integrações', bot: 'bot', test: 'testar', sessions: 'sessões', reset: 'reiniciar',
    pause: 'pausar', block: 'bloquear', unblock: 'desbloquear', blocklist: 'bloqueados', mute: 'silenciar', pin: 'fixar', read: 'ler', typing: 'digitando', presence: 'presença', profile: 'perfil', privacy: 'privacidade', about: 'recado',
    community: 'comunidade', channel: 'canal', member: 'membro', members: 'membros', add: 'adicionar', remove: 'remover', join: 'entrar', leave: 'sair', invite: 'convite', edit: 'editar', revoke: 'apagar para todos', reaction: 'reação',
    download: 'baixar', media: 'mídia', activity: 'atividade', metrics: 'métricas', optout: 'não perturbe', calls: 'chamadas', reject: 'recusar', check: 'conferir', numbers: 'números', avatar: 'foto', sandbox: 'teste', simulate: 'simular', receive: 'receber',
    rotate: 'girar', token: 'token', s3: 'S3', chatwoot: 'Chatwoot', approve: 'aprovar', request: 'pedido', requests: 'pedidos', subscribe: 'acompanhar', unread: 'não lida', mark: 'marcar', name: 'nome', description: 'descrição', photo: 'foto',
};
function waTitle(name, lang) {
    const words = name.replace(/^whatsapp_/, '').split('_').map((w) => (lang === 'pt' ? WA_PT[w] ?? w : w));
    const s = words.join(' ');
    return 'WhatsApp: ' + s.charAt(0).toUpperCase() + s.slice(1);
}
export function titleFor(name, site) {
    const lang = site === 'es' ? 'es' : 'pt';
    const table = lang === 'es' ? { ...PT, ...ES } : PT;
    if (name.startsWith('whatsapp_'))
        return waTitle(name, lang);
    return table[name];
}
/** Faz toda ferramenta registrada depois ganhar o título (sem sobrescrever um título já definido). */
export function withTitles(server, site) {
    const original = server.registerTool.bind(server);
    server.registerTool = (name, config, cb) => {
        const title = config?.title ?? titleFor(name, site);
        return original(name, title ? { ...config, title } : config, cb);
    };
}
