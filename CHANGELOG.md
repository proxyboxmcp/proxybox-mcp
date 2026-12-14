# Changelog

## 0.9.2 — 13/12/2026

Só acréscimos (conferido por `test/compat.mjs`): nenhuma ferramenta, parâmetro ou valor aceito foi removido. Testes novos em `test/v092.mjs`.

### Revenda: proxies entregues, margem e vencimentos (API da Onda 6)
- **8 ferramentas novas**, só para chave de conta de revenda (as 4 de consulta também para chave só de leitura): `revenda_proxies`, `revenda_entregas`, `revenda_consumo`, `revenda_vencimentos` (consulta) e `revenda_entregar_proxy`, `revenda_editar_entrega`, `revenda_retirar_entrega`, `revenda_preco_agentes` (escrita). Passam a ser 19 ferramentas `revenda_*`.
- **Entregar e retirar proxy pedem `confirmar: true`** (o cliente recebe aviso ou perde o acesso). Nenhuma cobra a carteira (o proxy já é do revendedor). Erro de conexão ou 5xx ao entregar/retirar não é repetido sozinho: o aviso manda conferir com `revenda_entregas`. Editar entrega e anotar o preço dos Agentes só mudam anotações do revendedor e não pedem confirmação; `null` apaga.
- `revenda_consumo` resume custo, cobrança e margem do mês e quem está sem preço; `revenda_vencimentos` avisa quando a carteira não cobre as renovações automáticas. Nome, e-mail, rótulo e observação continuam tratados como dado de terceiros.
- Erro 422 da API com o campo (`field`) mostra o campo na mensagem. Avisos (webhooks) novos documentados: `reseller.assignment.created|revoked`, `reseller.wallet.low_balance`, `reseller.whatsapp.disconnected|reconnected`.

### M8 da auditoria: compras idênticas na mesma sessão
- `comprar`, `renovar_proxy`, `numero_virtual_comprar` e `instancia_whatsapp_criar` ganham o parâmetro opcional `chave_repeticao` (já existia em `sms_comprar` e na revenda): sem ele, duas chamadas idênticas continuam sendo uma só (repetição segura, e o aviso agora ensina o parâmetro); com uma chave diferente, é uma segunda compra de verdade, dentro do limite de gasto. A chave nunca vai crua: vira hash com a operação e os dados.

## 0.9.1 — 13/12/2026

Correções da revisão independente da 0.9.0 (nenhuma ferramenta, parâmetro ou valor aceito foi removido). Cada item tem teste em `test/v091.mjs`.

### Dinheiro (revenda)
- **Repetição não escapa do limite:** o MCP lê o saldo antes e depois de TODA cobrança (também de chamada repetida) e conta no gasto o que a carteira realmente caiu. Se a API tratar uma chave repetida como nova (janela de repetição expirada), a cobrança entra no gasto e o aviso diz; repetição que não cabe no limite restante nem é reenviada.
- **Resposta perdida depois de cobrar** (erro de conexão, tempo esgotado, 5xx): a chamada fica pendente antes do envio; o preço conta como gasto possível e a mensagem diz "pode ter sido cobrado; confira o revenda_extrato; repetir a mesma chamada é seguro". A repetição resolve sem contar em dobro; recusa 4xx devolve o preço ao limite.
- **Depósito durante a cobrança não vira "nada cobrado":** sem queda observável na carteira o MCP não afirma que nada foi cobrado nem manda repetir com chave nova; conta o preço cotado e manda conferir o extrato (a API não informa se foi repetição).
- **`chave_repeticao` nunca vai crua:** vira hash junto com operação, cliente e plano/pacote. Mesma chave para outro cliente, plano ou pacote é outra cobrança; a composta é a registrada como já cobrada.
- **Renovação automática exige limite de gasto > 0 e >= preço do plano** (em `revenda_renovacao_agentes` e em `revenda_ativar_agentes` com `renovacao_automatica`); a resposta avisa que cobra todo mês fora do limite da sessão. Conferido no servidor: retomar, manter e reativar não cobram (documentado e testado).
- Chave de repetição automática estável no dia (UTC) por chave de API também no modo local (antes mudava a cada reinício).

### Segurança e mensagens
- Nome, e-mail e observação de cliente são dado de terceiros: instruções do servidor, descrições e respostas de `revenda_clientes`/`revenda_ver_cliente` avisam; no modelo `novo_cliente_agentes` entram entre aspas, em uma linha, sem caracteres de controle (plano só se for um dos três).
- Corpo de erro que não é JSON (HTML de CDN/proxy) nunca é repassado: 5xx vira "serviço indisponível", outros "resposta inesperada (HTTP n)".
- Modo local: falha passageira (rede, 5xx, 429) em `GET /reseller` ao abrir a sessão é tentada de novo (até 3 vezes) em vez de esconder as ferramentas até reiniciar.
- Documentação: comentário de cabeçalho corrigido (a chave vai só no cabeçalho); `preco_brl` do pacote de IA é o valor do pacote; reenviar convite pode mandar um segundo e-mail depois de erro de conexão.

## 0.9.0 — 13/12/2026

Só acréscimos: nenhuma ferramenta, parâmetro ou valor aceito da 0.8.0, 0.7.0, 0.6.0 ou 0.5.0 foi removido (conferido por `test/compat.mjs`).

### Revenda
- **11 ferramentas `revenda_*`** para quem é revendedor aprovado da ProxyBox (API `/api/v1/reseller`): `revenda_resumo`, `revenda_precos`, `revenda_clientes`, `revenda_ver_cliente`, `revenda_extrato`, `revenda_convidar_cliente`, `revenda_acao_cliente`, `revenda_ativar_agentes`, `revenda_acao_agentes`, `revenda_renovacao_agentes` e `revenda_recarregar_ia`.
- **Só aparecem para chave de conta de revenda** (o servidor confere uma vez, em `GET /reseller`, e no MCP remoto guarda o resultado com a chave). Chave de cliente comum, chave restrita por produto, API de revenda desligada e o .es: nenhuma ferramenta nova. Chave de revenda só de leitura: só as 5 de consulta.
- **Dinheiro:** `revenda_ativar_agentes` e `revenda_recarregar_ia` saem da carteira DO REVENDEDOR. Cotam antes (preço da tabela de atacado da faixa, pacotes de IA da própria API), só cobram com `confirmar: true` e dentro do limite de gasto da sessão (fila por chave, sem corrida), mandam `Idempotency-Key` e repetir a mesma chamada não cobra de novo. Saldo insuficiente (402) e Termos de revenda não aceitos (409) viram mensagem clara e nada é cobrado.
- Convidar cliente (envia e-mail), reenviar convite, remover cliente, cancelar Agentes e ligar a renovação automática também pedem `confirmar: true`. Pausar, reativar, retomar e desligar a renovação não pedem.
- 2 modelos de pedido de revenda (`minha_revenda`, `novo_cliente_agentes`) e um bloco de revenda no `como_comecar`; `situacao_da_chave` mostra se a conta é de revenda; as instruções do servidor avisam as regras.
- Falha passageira ao conferir a revenda (rede, 5xx, limite de chamadas) não esconde as ferramentas por 5 minutos no remoto: confere de novo em 15 segundos.
- Testes: `test/v09.mjs` (API de revenda falsa que imita as regras da real) e teste de integração contra uma cópia de staging do site.

## 0.8.0 — 05/12/2026

Só acréscimos: nenhuma ferramenta, parâmetro ou valor aceito da 0.7.0, 0.6.0 ou 0.5.0 foi removido (conferido por `test/compat.mjs`). Uma mudança de comportamento: sem nenhuma chave o programa não sai mais com erro; sobe só com a ajuda.

### Chegar até o MCP
- **Instalação com um clique no Claude Desktop** (`proxybox-mcp-0.8.0.mcpb`): pede a chave numa tela (guardada como dado sensível), o site e o limite de gasto; não exige instalar o Node.js.
- **MCP remoto:** `proxybox-mcp --http` sobe o mesmo conjunto de ferramentas por HTTP (`POST /mcp`, chave no cabeçalho `Authorization: Bearer`). Sem sessão, sem banco, sem log da chave, sem acesso a arquivos da máquina, 120 chamadas por minuto por chave. Sem OAuth. O endereço público depende de onde for hospedado (guia em `remoto/LEIA-ME.md` do repositório).
- **Sem chave, só a ajuda:** `buscar_ajuda` (procura nos guias públicos da ProxyBox e devolve os trechos com o link) e `como_comecar`.
- Material pronto para publicar no npm (`@proxybox/mcp`) e nos catálogos de MCP (registro oficial, Glama e outros): pasta `registros/` do repositório.

### Ferramentas novas
- `situacao_da_chave`: o que a chave pode fazer agora (leitura ou escrita, chave de teste, produtos liberados, quanto do limite da sessão já foi usado). A chave vencida agora aparece como "vencida" (antes, "inválida"), e IP ou produto não permitido avisam já na partida.
- `testar_varios_proxies` (até 25 por chamada), `exportar_proxies_em_lote` (até 50), `checar_site_pelo_proxy` e `abrir_pagina_pelo_proxy` (um acesso pelo proxy do usuário, só http/https, sem endereços internos, 60 por sessão; o texto da página é conteúdo de terceiros).
- **Número Virtual no .es:** compra e renovação com o saldo da conta em dólar (`inicio_imediato` obrigatório, 1 por vez, regras da API repassadas: e-mail confirmado, carteira aberta, teto de números); sem webhook e sem aviso por e-mail, que a API não oferece lá.
- **WhatsApp 1.4:** `humanize` (ajustes e texto), `risk_alert`, `include_code` no Pix, latitude, longitude e convidados extras no evento, `delete_media` ao apagar conversa, `sender` ao fixar mensagem em grupo, `id` ao ler mensagens, filtros de agendamentos e de conversas por etiqueta; novas `whatsapp_integrations_delete` e `whatsapp_integrations_chatwoot_rotate_token`.

### Para o assistente trabalhar melhor
- Título legível em todas as ferramentas; resposta também em `structuredContent`.
- 7 modelos de pedido (4 no .es) e o recurso `proxybox://guia`. Os modelos mandam cotar, mostrar o total e parar para confirmar antes de cobrar.
- As instruções do servidor avisam quando a chave é de teste, só de leitura ou restrita, e mandam usar `buscar_ajuda` antes de responder de cabeça.

### Segurança
- Acesso pelo proxy do usuário: só GET, portas 80, 443, 8080 e 8443, sem usuário e senha na URL, sem localhost nem IPs privados, no máximo 3 redirecionamentos (cada destino passa pelas mesmas travas), corpo de até 1,5 MB; a senha do proxy nunca entra em mensagem de erro.
- Chaves que chegam do pacote de um clique como texto `${user_config...}` sem troca valem como vazias.
- Os testes que vão para o repositório público guardam a lista de nomes proibidos em base64, não em texto.
- **Teto de gasto sem corrida:** compra, renovação, Número Virtual, SMS e instância de WhatsApp passam por uma fila por chave (duas chamadas ao mesmo tempo não enxergam o mesmo saldo), recusam cotação sem valor legível e repetir uma compra já feita continua pedindo `confirmar=true`.
- **Endereços internos:** além dos IPv4, são recusados IPv6 mapeado, NAT64, 6to4, locais e multicast, e nomes com ponto final (`localhost.`).
- **Leitura de páginas em tempo linear:** uma página feita para travar o programa não trava mais; o texto lido é limitado a 400 KB e o tempo limite vale também para ler o corpo das respostas da API.
- **MCP remoto mais robusto:** endereços malformados não derrubam o servidor, as vagas de quem desiste no meio voltam na hora, no máximo 8 chamadas ao mesmo tempo por chave e 5 mensagens por pedido, limite por IP antes de consultar a API (e memória de chaves recusadas), o limite de 60 acessos por proxy vale por chave e o log não aceita texto do cliente com quebra de linha.
- A instância de WhatsApp paga continua dependendo do valor que o usuário informa em `preco_maximo_brl` (a API não informa o preço antes): a descrição agora diz que o teto vale pelo valor informado.

## 0.7.0 — 05/12/2026

Acompanha o que a API ganhou depois da 0.6.0 (revenda, chave de teste, aviso da conta e instâncias de WhatsApp). Só acréscimos: nenhuma ferramenta, parâmetro ou valor aceito da 0.6.0 foi removido (conferido por `test/compat.mjs`).

### Revenda
- `comprar` aceita `referencia` (o id do seu cliente final, até 100 letras): volta no pedido e em cada proxy.
- `listar_proxies`: filtros `referencia`, `plano`, `pais` (2 letras), `vence_antes`, `vence_depois`, `criado_depois` e `por_pagina`. `listar_pedidos`: `referencia`, `plano`, `criado_depois`, `atualizado_desde` e `por_pagina`. Datas no formato AAAA-MM-DD.
- Novas: `renomear_proxy` (muda o nome do proxy, sem cobrança), `cancelar_pedido` (só pedido ainda não pago; pede `confirmar`) e `extrato_carteira` (entradas e saídas com o saldo depois de cada lançamento).

### Aviso automático (webhook) da conta
- As 7 ferramentas `numero_virtual_webhook_*` já falavam com as rotas certas: o aviso é um só para a conta inteira. As descrições agora dizem isso e listam os eventos de pedidos, proxies e depósitos (`order.delivered`, `order.failed`, `order.canceled`, `proxy.expiring`, `proxy.expired`, `proxy.replaced`, `deposit.paid`, `auto_renew.failed`).

### Chave de teste (sandbox)
- Quando a API responde como chave de teste (`sandbox: true` ou cabeçalho `X-ProxyBox-Sandbox`), toda resposta vem marcada como simulação, sem o "Cobrado R$ …", e a escrita simulada não entra no limite de gasto da sessão.

### Instâncias de WhatsApp pela API de conta (só .com.br)
- Novas: `instancia_whatsapp_listar`, `instancia_whatsapp_ver`, `instancia_whatsapp_criar`, `instancia_whatsapp_cancelar` e `instancia_whatsapp_nova_chave`.
- A API não informa o preço antes de criar uma instância paga (`with_ip`, `byoip`). Por isso esses planos exigem `confirmar: true`, limite de gasto maior que zero e `preco_maximo_brl`, o valor visto no painel; o valor realmente cobrado entra no gasto da sessão e, se passar do máximo informado, o assistente avisa. O plano `sandbox` é grátis. A chave da instância aparece uma única vez na resposta.
- Cancelar não devolve o valor e trocar a chave invalida a antiga na hora: os dois pedem `confirmar: true`.

### SMS
- `sms_ver`: a API consulta o número no máximo a cada 5 segundos; antes disso devolve o estado guardado. O assistente passa a dizer em quantos segundos olhar de novo.

### Testes
- Novo `test/v07.mjs` (65 verificações) e `test/compat.mjs`, que abre a versão anterior e confere ferramenta por ferramenta e parâmetro por parâmetro que nada sumiu ou ficou mais exigente.

## 0.6.0 — 05/12/2026

Acompanha a API que mudou em 05/12/2026.

### Cobrança e repetição
- Toda ferramenta que cobra (`comprar`, `renovar_proxy`, `numero_virtual_comprar`, `numero_virtual_renovar`, `sms_comprar`) manda `Idempotency-Key` (cabeçalho) e `idempotency_key` (corpo) com o mesmo valor. A renovação do Número Virtual mandava só o cabeçalho.
- Repetição automática só em erro de rede, tempo esgotado ou 5xx (até 2 vezes, sempre com a mesma chave). 4xx nunca é repetido sozinho. `gerar_pix` não é repetido sozinho: a API ainda não deduplica depósitos.
- A compra do Número Virtual diz que repetir uma compra já feita é o mesmo pedido, em vez de dizer "cobrado".

### Número Virtual
- `numero_virtual_comprar`: escolha de plano (`plano`: 30, 90, 360 ou 720 dias; sem ele a ferramenta lista as opções e pergunta, em vez de comprar sempre o primeiro), `referencia`, `avisar_codigo_por_email`, `quantidade` até o `max_quantity` do catálogo. Mostra cobrado e saldo da carteira e explica quando a compra parou no meio (`stopped_reason`).
- `numero_virtual_renovar`: aceita `plano` (troca o prazo) e não diz mais "30 dias".
- `numero_virtual_listar`: filtros `status`, `plano`, `referencia`, `telefone`, `vence_antes`, `vence_depois`, `por_pagina`, `pagina`.
- Novas: `numero_virtual_cancelar`, `numero_virtual_referencia`, `numero_virtual_aviso_email`, `numero_virtual_webhook_ver`, `_salvar`, `_testar`, `_apagar`, `_novo_segredo`, `_entregas`, `_reenviar`.

### SMS avulso (só .com.br)
- Novas: `sms_servicos`, `sms_paises`, `sms_faixas`, `sms_comprar` (com `Idempotency-Key`, `max_price_brl` igual ao preço visto, país, faixa, DDD e linha), `sms_ver`, `sms_cancelar`.

### Carteira
- Novas: `ver_deposito` (só .com.br) e `carteira_renovacao_automatica`.
- `gerar_pix`: `cpf_cnpj`, `celular` e novo `nome_pagador` são de quem paga aquele Pix e não alteram o CPF da conta.

### Proxies
- `listar_proxies`: o filtro de situação aceitava `suspended`, que não existe; agora `active`, `provisioning`, `expired`, `canceled`, `replaced`, `error`.
- `listar_pedidos`: descrição com o significado de `delivered`, `processing` e `awaiting_payment`.
- `cotar` e `comprar`: `dispositivos_extra`. `comprar`: também `regiao` e `finalidade`.

### Erros
- `429 rate_limited` usa o `retry_after` do corpo (e do cabeçalho) e diz quanto esperar. `429 daily_limit_reached`, `401 key_expired`, `403 ip_not_allowed` e `403 product_not_allowed` repassam a mensagem da API e mandam ajustar a chave em Painel → API Keys. `402` diz quanto falta de saldo. `409 too_early` diz quantos segundos esperar.

### Outros
- Sem mudança nas ferramentas `whatsapp_*`.
- Os testes antigos de WhatsApp (`test/run.mjs`) dependiam de arquivos que só existem no servidor e não vieram; ficou o `test/v05.mjs`. Novo `test/v06.mjs`.

## 0.5.0 — 14/11/2026
Ferramentas `whatsapp_*` (cobrança PIX, evento, bloqueio, silenciar, comunidades, canais, grupos, presença) e Número Virtual.
