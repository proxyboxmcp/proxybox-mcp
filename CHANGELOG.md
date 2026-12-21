# Changelog

## 0.10.1 — 16/12/2026

O MCP passa a cobrir **todas as rotas da API de revenda** (as 44 operações do OpenAPI 1.2.0 de 16/12/2026) e ganha as travas de segurança da revisão da revenda. **Mudanças que NÃO são só acréscimo** (decisões do dono, todas em nome de segurança): a ferramenta `revenda_link_de_entrada` saiu e `pausar` (cliente e Agentes) passou a pedir `confirmar=true`. Nada mais foi removido: todos os parâmetros e valores aceitos antes continuam aceitos (conferido por `test/compat.mjs` e `test/compat-revenda.mjs`). Testes novos em `test/v101.mjs`.

### O que saiu
- **`revenda_link_de_entrada`** (decisão do dono, 16/12/2026): o link de entrada do cliente foi desligado na API (responde 403 `login_link_disabled`) e não consta mais da documentação pública. O caminho para ver o painel de um cliente é o "Ver como" (somente leitura, com motivo) no painel. O texto das instruções, do README e da ajuda foi atualizado.

### 17 ferramentas novas de revenda (44 `revenda_*` no total com o catálogo liberado)
Só aparecem para chave de conta de revenda **quando o site já está com a API nova** (o MCP confere `limits` em `GET /reseller`); com a API anterior continuam as 27 de sempre, então o MCP pode ser atualizado antes do site. As de consulta valem também para chave só de leitura.
- **Renovar agora e trocar de plano dos Agentes** (só se `features.agents` estiver ligado): `revenda_simular_renovacao` e `revenda_simular_troca_plano` (consulta: valor, saldo da carteira, se cobre, vencimento; nada é cobrado) e `revenda_renovar_agentes_agora` e `revenda_trocar_plano_agentes` (**gastam da carteira do revendedor**: a simulação vem antes, só cobram com `confirmar=true` depois de o usuário aprovar, dentro do limite de gasto, com `Idempotency-Key` sempre e `chave_repeticao` opcional). Renovar nunca cobra o mesmo ciclo duas vezes; subir de plano cobra só a diferença dos dias que faltam; descer não cobra, mas também pede `confirmar=true`. Tratam `too_early`, `cancel_pending`, `agents_suspended`, `renew_first`, `insufficient_balance`.
- **Números virtuais** (só com o catálogo): `revenda_numeros` (`GET /numbers`, ou `GET /clients/{id}/numbers` com `cliente_id`), `revenda_entregar_numero` (`confirmar=true`; não cobra; o cliente recebe e-mail com a marca) e `revenda_retirar_numero` (`confirmar=true`, manda `confirm=true`; o número continua do revendedor).
- **WhatsApp do cliente e IA própria**: `revenda_whatsapp_cliente` (estado sem QR; avisa quando o WhatsApp caiu) e `revenda_ia_propria` (só leitura).
- **Avisos (webhook) da revenda**: `revenda_avisos_ver`, `revenda_avisos_salvar` (o **segredo aparece uma única vez**, nunca é repetido nem guardado, e não há repetição automática), `revenda_avisos_apagar`, `revenda_avisos_testar`, `revenda_avisos_trocar_segredo` (o novo aparece uma vez), `revenda_avisos_grupos`, `revenda_avisos_envios` e `revenda_avisos_reenviar`. Salvar, apagar, trocar o segredo e mexer nos grupos pedem `confirmar=true`. Para a revenda, usar estas e não `numero_virtual_webhook_*` (é o mesmo endereço, mas aqui há grupos e a lista de envios).
- Modelo de pedido novo `renovar_ou_trocar_plano` (simula e só com o OK do usuário cobra).

### Segurança das ferramentas que gastam ou param algo
- **`confirmar=true` explícito e `confirm=true` enviado à API** em: pausar e remover cliente (`revenda_acao_cliente`), pausar e cancelar Agentes (`revenda_acao_agentes`), retirar proxy (`revenda_retirar_entrega`) e retirar número. **Pausar não pedia confirmação na 0.10.0 e passa a pedir** (pausar o cliente para os Agentes na hora). O texto de **remover** agora diz a verdade: tira os acessos entregues na hora; os Agentes seguem até o fim do ciclo já pago, sem renovar e sem devolução.
- **Simulação antes de gastar**: `revenda_ativar_agentes` e `revenda_recarregar_ia` agora mostram também o saldo da carteira e se cobre quando ainda não foram confirmadas. As descrições orientam o modelo a mostrar a simulação e pedir a aprovação do usuário.
- **O resultado vem da própria resposta da API** (`amount_brl`, `pack_brl`, `wallet_balance_brl`, `ia_balance_brl`, `replayed`, cabeçalho `Idempotent-Replayed`): com a API nova o MCP não lê mais a carteira antes e depois; o limite de gasto conta exatamente o que a API cobrou e uma repetição devolvida pela API nunca conta de novo. Com a API anterior segue o caminho da 0.9.x.
- **Recarga de IA pendente (HTTP 202 `status: pending`)**: o valor saiu da carteira mas o painel de Agentes ainda não confirmou. O MCP conta como gasto e diz **"NÃO repita"**: o crédito entra sozinho (aviso `reseller.ia.topup`) ou o valor volta para a carteira em até 24 horas. Também tratados: 409 `no_account`, 502 `not_confirmed` (o valor voltou), 503 `unavailable`.
- **`revenda_responder_pedido`**: aprovar não entrega nada. Quando a API responde `delivery_required`, o texto avisa que falta o passo seguinte e o dado traz `entrega_pendente` e `proximo_passo` (`revenda_entregar_numero`, `revenda_entregar_proxy` ou `revenda_ativar_agentes`).
- **`revenda_convidar_cliente`**: mostra `email_sent` (se o e-mail NÃO saiu, diz como reenviar), os convites restantes (`X-Invites-Remaining`) e trata 409 `already_client`/`client_limit`/`brand_required`/`brand_suspended` e 429 `rate_limited`/`resend_cooldown` com o tempo de espera.
- **Erros em português**: os 48 códigos de erro do contrato (`info.x-errors` do OpenAPI) viram frases claras (409 `idempotency_conflict`, 402 `insufficient_balance`, 409 `terms_required`, `client_not_active` com o motivo, `request_in_progress`, `invalid_url`...). Respostas 5xx só são tratadas como "nada foi cobrado" quando a API mesma diz isso (`unavailable`, `no_price`, `create_failed`, `failed`, `not_confirmed`); página de erro de proxy ou CDN continua contando como "pode ter sido cobrado".
- `revenda_resumo` mostra os limites (convites por dia, clientes em aberto); `revenda_extrato` avisa se o extrato não fecha com o saldo; `revenda_consumo` avisa que só a recarga de IA é do mês pedido (o resto é a situação de agora); `revenda_vencimentos` lista também números virtuais (sem custo estimado).

### Interno
- `api.js`: guarda os cabeçalhos da última resposta (`Idempotent-Replayed`, `X-Invites-*`) e `DELETE` aceita query (`?confirm=true`).
- `diagnoseKey` devolve `resellerV2` e `resellerAgents` (a partir de `limits` e `features.agents`).
- Testes: `test/v101.mjs` (cobertura das 44 operações do contrato, dinheiro, 202, repetição, 48 códigos de erro, avisos, números, remoto); os testes da 0.9.x e 0.10.0 que chamavam `pausar` sem `confirmar` ou o link de entrada foram atualizados de propósito.

## 0.10.0 — 14/12/2026

Só acréscimos (conferido por `test/compat.mjs` e `test/compat-revenda.mjs` contra a 0.9.2): nenhuma ferramenta, parâmetro ou valor aceito foi removido nem ficou mais exigente. Testes novos em `test/v10.mjs`.

### Revenda: catálogo de serviços, pedidos, marca e link de entrada (API de revenda 3)
- **9 ferramentas novas**, só para chave de conta de revenda **com o catálogo liberado** (o servidor avisa em `GET /reseller`, campo `features.catalog`; sem isso nenhuma aparece e a conta se comporta como na 0.9.2). De consulta, também para chave só de leitura: `revenda_catalogo`, `revenda_servicos_cliente`, `revenda_pedidos`, `revenda_marca`. De ação: `revenda_salvar_catalogo`, `revenda_definir_servicos_cliente`, `revenda_responder_pedido`, `revenda_alterar_marca` e `revenda_link_de_entrada`. Total para revendedor com catálogo: 28 ferramentas `revenda_*` (13 de consulta).
- **Nenhuma cobra a carteira.** Mesmo assim as de ação pedem `confirmar: true` (mudam o que o cliente vê, avisam o cliente ou dão acesso à conta dele). Sem `confirmar`, mostram o estado atual e o que mudaria.
- `revenda_responder_pedido` usa chave de repetição fixa por (pedido, ação, recado): erro de rede ou 5xx é repetido com a mesma chave e a API não responde nem avisa o cliente duas vezes. Aprovar só registra a resposta: a mensagem diz o que falta (`next`: ativar Agentes ou entregar proxy).
- `revenda_link_de_entrada`: o endereço aparece uma vez, com aviso de segredo, 90 segundos e uso único; **nunca é repetido sozinho** (resposta perdida = o endereço não é recuperável) e não vai para registro nenhum.
- Nome do cliente e recado de pedido são texto de terceiros: tratados como dado, nunca como instrução (nas descrições, nas respostas e no modelo `pedidos_dos_clientes`).
- Erro 422 de formato (`validation_error`) mostra o que cada campo reclamou; 404 de catálogo desligado diz que o catálogo não está liberado.
- Modelo de pedido novo: `pedidos_dos_clientes`. `situacao_da_chave` lista o catálogo entre os produtos liberados.
- Avisos (webhooks) novos documentados na API: `reseller.request.created|approved|denied`, `reseller.service.updated`, `reseller.platform_access` (a equipe da plataforma abriu "ver como o cliente": só motivo e horário).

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
