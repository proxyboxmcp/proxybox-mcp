# proxybox-mcp

Servidor MCP da [ProxyBox](https://proxybox.com.br): liga o Claude, o Cursor e o VS Code aos seus proxies dedicados (IPv4, ISP residencial, móvel 4G/5G, residencial por GB e IPv6) ao Número Virtual, ao SMS avulso, à carteira, às instâncias de WhatsApp da conta e, em beta, à API de WhatsApp. Sem chave nenhuma ele ainda responde dúvidas com os guias públicos, e também roda como MCP remoto (HTTP).

Servidor MCP de [ProxyBox](https://proxybox.es) para Claude, Cursor y VS Code. Instrucciones en español más abajo.

## Português (proxybox.com.br)

1. Crie uma chave em [Chaves de API](https://proxybox.com.br/app/api-keys). A página já mostra este bloco preenchido.
2. Cole no arquivo de servidores MCP do seu programa:

```json
{
  "mcpServers": {
    "proxybox": {
      "command": "npx",
      "args": ["-y", "https://proxybox.com.br/mcp/proxybox-mcp-0.10.1.tgz"],
      "env": {
        "PROXYBOX_TOKEN": "SUA_CHAVE",
        "PROXYBOX_SITE": "br",
        "PROXYBOX_LIMITE_GASTO": "0"
      }
    }
  }
}
```

3. Reinicie o programa e peça: "quais proxies eu tenho?".

### Instalar com um clique (Claude Desktop)

Baixe [proxybox-mcp-0.10.1.mcpb](https://proxybox.com.br/mcp/proxybox-mcp-0.10.1.mcpb) e abra o arquivo no Claude Desktop (Configurações → Extensões → Instalar extensão). Ele pede a chave numa tela (guardada como dado sensível), o site e o limite de gasto, e **não exige instalar o Node.js**.

### Sem chave: só a ajuda

Sem nenhuma chave configurada o programa sobe só com `buscar_ajuda` (procura nos guias públicos e devolve os trechos com o link) e `como_comecar` (como criar a chave e colar a configuração). Com chave, `situacao_da_chave` mostra o que ela pode fazer agora (leitura ou escrita, chave de teste, produtos liberados, quanto do limite da sessão já foi usado).

### MCP remoto (HTTP)

`proxybox-mcp --http --port 8787` sobe o mesmo conjunto de ferramentas por HTTP (`POST /mcp`), para hospedar um endereço seu e ligar o Claude (conector personalizado), o n8n ou outro programa sem instalar nada no computador de cada usuário. A chave vai no cabeçalho `Authorization: Bearer <chave>` (e, se quiser, `X-ProxyBox-Site`, `X-ProxyBox-Limite-Gasto` e `X-ProxyBox-WhatsApp-Key`); o servidor não guarda a chave nem a escreve em log, não lê arquivos da máquina e limita 120 chamadas por minuto por chave. Não tem OAuth. Ponha HTTPS na frente (nginx ou Cloudflare Tunnel).

| Variável | O que faz |
|---|---|
| `PROXYBOX_TOKEN` | Chave da API de proxies. Sem ela o programa sobe só com a ajuda. Chave só de leitura esconde as ferramentas de escrita. |
| `PROXYBOX_WHATSAPP_KEY` | Chave da instância de WhatsApp (`pbwa_…`). Para as ferramentas `whatsapp_*` (beta). |
| `PROXYBOX_SITE` | `br` (padrão) ou `es`. Define idioma e regras de compra. |
| `PROXYBOX_LIMITE_GASTO` | Teto para compras e renovações nesta sessão (reais no site `br`, dólares no `es`). `0` (padrão) = só cota. |

Guia completo: https://proxybox.com.br/docs/usar-proxybox-no-claude-cursor-mcp

## WhatsApp (beta)

A partir da versão 0.2.0 (0.2.1 acrescentou QR, código de pareamento, reiniciar/desconectar, lista "não perturbe", recusar chamadas e `expires_in`; 0.3.0 acrescentou botões, status, avisos por consulta, atividade e métricas, etiquetas, aprovação do dono, integrações com Chatwoot, S3 e bots e o modo de teste; 0.3.1 tira lista e carrossel, que o WhatsApp não mostra; 0.5.0 acrescentou cobrança PIX com "copia e cola", evento, bloquear contato, silenciar e apagar conversa, fixar mensagem, recado e privacidade, comunidades, criar canal, ajustes de grupo, etiqueta de membro, presença, vídeo redondo e apagar status) o pacote também traz ferramentas `whatsapp_*` para a API de WhatsApp da ProxyBox. **Beta**: 43 delas já foram provadas em aparelho real (10–12/11/2026); as demais (marcadas `[beta]`) ainda não. Botões de resposta, link, copiar e ligar funcionam; **lista e carrossel não** (o WhatsApp mostra "mensagem incompatível").

Acrescente a chave da sua instância (painel → WhatsApp → API) ao `env`:

```json
"env": {
  "PROXYBOX_WHATSAPP_KEY": "pbwa_...",
  "PROXYBOX_WHATSAPP_BASE": "https://proxybox.com.br/api/whatsapp/v1"
}
```

`PROXYBOX_WHATSAPP_BASE` é opcional. Dá para usar só a chave do WhatsApp, só a de proxies, ou as duas.

- Quem **envia ou altera** (`whatsapp_send_*`, apagar/editar mensagem, `whatsapp_group_*` que mudam algo, perfil, canais, recusar chamada) só roda com `confirm: true`. Sem isso nada é chamado e o assistente pergunta a você.
- Um destinatário por chamada. Não existe envio em massa.
- O assistente **nunca aprova** o próprio envio: `approval: true` deixa a mensagem esperando o dono no painel, e não há ferramenta de aprovar ou recusar.
- Segredos (tokens, chaves, segredo de assinatura) nunca são repetidos nas respostas.
- Mídia: `media_url` (https) ou `media_path` (arquivo local que **você** informou, só dentro da pasta atual ou da sua pasta pessoal).
- Erros da API voltam com o `error` e o `retry_after`; limite (429) é repetido no máximo 1 vez.

A lista completa das ferramentas aparece no próprio assistente (cada uma tem descrição e parâmetros).

## Revenda (conta de revendedor, proxybox.com.br)

Se a sua conta é de **revendedor aprovado** e a API de revenda está liberada, o MCP mostra sozinho as ferramentas `revenda_*` e, **desde a 0.10.1, cobre todas as rotas da API de revenda** (as 44 operações do OpenAPI 1.2.0, de 16/12/2026): 44 ferramentas ao todo com o catálogo de serviços liberado na conta (33 sem o catálogo; só as 20 ou 14 de consulta se a chave for de leitura). Para qualquer outra chave elas nem aparecem. As ferramentas da 0.10.1 só aparecem quando o site já está com a API nova (o MCP confere sozinho em `GET /reseller`, campo `limits`), então dá para atualizar o MCP antes do site sem mostrar nada que daria erro. Servem para trabalhar com os seus clientes pelo assistente, sem abrir o painel:

- **Consulta:** `revenda_resumo` (faixa, desconto, clientes pagantes, saldo, Termos aceitos, pacotes de IA), `revenda_precos` (tabela de atacado e margem), `revenda_clientes` e `revenda_ver_cliente`, `revenda_extrato`.
- **Clientes:** `revenda_convidar_cliente` (manda e-mail de verdade, só com `confirmar: true`) e `revenda_acao_cliente` (pausar, reativar, reenviar convite, remover; **pausar**, reenviar e **remover** pedem `confirmar: true`; remover tira os acessos entregues na hora e os Agentes seguem até o fim do ciclo já pago, sem renovar e sem devolução). O convite mostra se o e-mail saiu de verdade (`email_sent`) e quantos convites restam nas próximas 24 horas (30 por dia, 500 clientes em aberto).
- **Agentes de IA do cliente:** `revenda_ativar_agentes` e `revenda_recarregar_ia` (**gastam da carteira do revendedor**, nunca do cliente; cotam antes pelo preço da sua faixa, só cobram com `confirmar: true` e dentro do `PROXYBOX_LIMITE_GASTO`, e repetir a mesma chamada não cobra de novo), `revenda_acao_agentes` (pausar, retomar, manter, cancelar; **pausar** e cancelar pedem `confirmar: true`) e `revenda_renovacao_agentes` (ligar pede `confirmar: true`, porque cobra a carteira todo mês).
- **Entrega de proxies aos clientes (0.9.2):** `revenda_proxies` (os seus proxies ativos que podem ser entregues, sem usuário nem senha, com a entrega atual), `revenda_entregas` (quem tem qual proxy, rótulo, preço de revenda, observação; filtra por cliente e por `active`/`revoked`), `revenda_entregar_proxy` (o cliente recebe um aviso com a sua marca e passa a ter o acesso: **só roda com `confirmar: true`**; um proxy só fica com um cliente por vez), `revenda_editar_entrega` (rótulo, preço de revenda e observação; `null` apaga) e `revenda_retirar_entrega` (o cliente perde o acesso, o proxy continua seu; **só roda com `confirmar: true`**). Nenhuma delas cobra a carteira: o proxy já é seu. Se a resposta de entregar ou retirar der erro de conexão, o MCP não repete sozinho: pode já ter acontecido (e o aviso ao cliente não pode sair duas vezes), então confira com `revenda_entregas`.
- **Margem e vencimentos (0.9.2):** `revenda_preco_agentes` anota quanto você cobra do cliente pelos Agentes (só você vê; `null` apaga; não cobra nada de ninguém), `revenda_consumo` (mês AAAA-MM: o que você paga, o que cobra, a margem por cliente, a recarga de IA do mês e quem ainda está sem preço) e `revenda_vencimentos` (o que vence nos próximos 1 a 60 dias e se a carteira cobre as renovações automáticas, com aviso do que falta).
- **Catálogo, pedidos e marca (0.10.0, só com o catálogo liberado na conta):** a conta mostra sozinha mais 8 ferramentas (e a de números virtuais, abaixo). Consulta (também com chave só de leitura): `revenda_catalogo` (o que você vende, o preço de venda e o recado de cada serviço), `revenda_servicos_cliente` (serviços ativos de um cliente, os que você liga à mão e os pedidos que esperam resposta), `revenda_pedidos` (pedidos "Quero este serviço" dos clientes; por padrão só os pendentes) e `revenda_marca`. Ação, todas com `confirmar: true` depois de o usuário aprovar e **nenhuma cobra a carteira**: `revenda_salvar_catalogo` (liga ou desliga um serviço, preço de venda, mostrar o preço ao cliente e recado), `revenda_definir_servicos_cliente` (a lista completa de serviços ligáveis à mão que ficam ligados para o cliente), `revenda_responder_pedido` (aprovar ou recusar; o cliente recebe aviso com a sua marca; aprovar só registra a resposta, e o que custa você ativa depois com `revenda_ativar_agentes` ou `revenda_entregar_proxy`; repetir a mesma resposta é seguro), e `revenda_alterar_marca` (nome, cor e contatos; o logo continua no painel). **Aprovar um pedido não entrega nada** (0.10.1): a resposta diz `entrega_pendente` e o próximo passo (`revenda_entregar_numero`, `revenda_entregar_proxy` ou `revenda_ativar_agentes`).
- **Saiu na 0.10.1: `revenda_link_de_entrada`.** O link de entrada do cliente foi desligado (a API responde 403 `login_link_disabled`); o caminho para ver o painel de um cliente é o "Ver como" (somente leitura) no painel.
- **Renovar agora e trocar de plano (0.10.1):** `revenda_simular_renovacao` e `revenda_simular_troca_plano` (só leem: valor, saldo da carteira, se cobre, vencimento) e `revenda_renovar_agentes_agora` e `revenda_trocar_plano_agentes` (**gastam da carteira do revendedor**: simulam antes, só cobram com `confirmar: true` depois de o usuário aprovar e dentro do `PROXYBOX_LIMITE_GASTO`; mandam `Idempotency-Key` sempre; nunca cobram o mesmo ciclo duas vezes). Renovar só vale a partir de 7 dias antes do vencimento e não com cancelamento agendado. Subir de plano vale na hora e cobra só a diferença dos dias que faltam (mínimo R$ 1,00); descer só vale no próximo vencimento e não cobra nada (mas também pede `confirmar: true`).
- **Números virtuais (0.10.1, só com o catálogo liberado):** `revenda_numeros` (sem cliente: os números livres e os entregues; com `cliente_id`: as entregas dele), `revenda_entregar_numero` (o cliente passa a ver o número e recebe e-mail com a sua marca; **só roda com `confirmar: true`**; não cobra nada) e `revenda_retirar_numero` (o número some do painel do cliente e continua seu; **só roda com `confirmar: true`**).
- **WhatsApp do cliente e IA própria (0.10.1):** `revenda_whatsapp_cliente` (estado do WhatsApp do cliente: conectado, aguardando o QR, caiu...; telefone mascarado e sem QR, quem lê é o cliente) e `revenda_ia_propria` (se você compartilha a sua chave de IA com os clientes).
- **Avisos (webhook) da revenda (0.10.1):** `revenda_avisos_ver` (endereço, estado, grupos e lista de avisos; nunca o segredo), `revenda_avisos_salvar` (endereço https público e, se quiser, grupos; no primeiro cadastro o **segredo aparece uma única vez**), `revenda_avisos_apagar`, `revenda_avisos_testar`, `revenda_avisos_trocar_segredo` (o novo aparece uma vez), `revenda_avisos_grupos` (liga e desliga `clients`, `agents`, `deliveries`, `whatsapp`, `wallet`, `requests`), `revenda_avisos_envios` (últimos 30 dias) e `revenda_avisos_reenviar`. Salvar, apagar, trocar o segredo e mexer nos grupos pedem `confirmar: true`. Use estas e não `numero_virtual_webhook_*` para a revenda (o endereço é o mesmo, mas aqui há os grupos e a lista de envios).
- **Mensagens de erro claras (0.10.1):** os 48 códigos de erro da API (saldo insuficiente, Termos, chave de repetição repetida com outro pedido, cliente que ainda não aceitou o convite, cedo demais para renovar, limite de convites...) viram frases em português que dizem o que fazer e se algo foi cobrado.
- **Modelo de pedido novo:** `pedidos_dos_clientes` (lista os pendentes e propõe a resposta de cada um, sem responder nada sozinho).
- **Avisos (webhooks) novos da revenda:** `reseller.assignment.created` e `reseller.assignment.revoked` (entrega e retirada de proxy), `reseller.wallet.low_balance` (carteira não cobre as renovações) e `reseller.whatsapp.disconnected` / `reseller.whatsapp.reconnected` (WhatsApp de um cliente). A lista completa de eventos da sua conta está em `revenda_resumo` (campo `webhook_events`).
- **Modelos de pedido:** `minha_revenda` e `novo_cliente_agentes` (só para quem é revendedor), `pedidos_dos_clientes` (com o catálogo) e `renovar_ou_trocar_plano` (0.10.1: simula e só com o seu OK renova agora ou troca o plano).
- Se os Termos de revenda ainda não foram aceitos no painel, as ações respondem isso e nada é cobrado; as consultas continuam liberadas.

### Dinheiro, repetição e limites (0.9.2; atualizado na 0.10.1)

- **Com a API nova (0.10.1) o valor cobrado vem da própria resposta** (`amount_brl`, `pack_brl`, `wallet_balance_brl`, `ia_balance_brl`, `replayed` e o cabeçalho `Idempotent-Replayed`): o MCP não lê mais a carteira antes e depois, conta no limite exatamente o que a API cobrou e diz o saldo novo. Uma repetição devolvida pela API (`replayed`) nunca conta de novo. **Recarga de IA pendente (HTTP 202):** o valor saiu da carteira mas o painel de Agentes ainda não confirmou; o MCP conta como gasto, manda **não repetir** e explica que entra sozinha ou volta em até 24 horas. Os parágrafos abaixo valem para a API anterior (sem `limits` em `GET /reseller`).
- **O que conta no limite de gasto é o que a carteira realmente caiu (API anterior).** O MCP lê o saldo antes e depois de toda cobrança, inclusive de uma chamada repetida. A API de repetição devolve só `ok` (não avisa que era repetição), então, se a carteira não mostrar queda, o MCP **não afirma que nada foi cobrado** (um depósito pode ter entrado ao mesmo tempo): conta o preço cotado no limite por segurança e manda conferir o `revenda_extrato`.
- **Resposta perdida (erro de conexão, tempo esgotado, 5xx) depois de enviar:** pode ter sido cobrado. O preço passa a contar como gasto possível e a mensagem manda conferir o extrato. Repetir a **mesma** chamada (mesmos dados, sem `chave_repeticao` nova) é seguro: a API não cobra duas vezes a mesma chave, e o preço não é contado em dobro.
- **Chamada já feita nesta sessão:** repetir não reenvia nada se o limite restante não cobrir outra cobrança igual; se cobrir, o MCP envia, confere a carteira e avisa se a API cobrou de novo.
- **`chave_repeticao`** (só para repetir de propósito uma cobrança igual no mesmo dia) nunca vai crua para a API: o MCP a mistura com a operação, o cliente e o plano ou pacote. A mesma chave com outro cliente, plano ou pacote é outra cobrança. Sem ela, a chave é automática e estável no dia (UTC) para a mesma chave de API, inclusive depois de reiniciar o MCP local.
- **`preco_brl` em `revenda_recarregar_ia`** é o próprio valor do pacote em reais (o pacote de R$ 100 custa R$ 100 da carteira do revendedor).
- **Renovação automática** cobra a carteira do revendedor todo mês, sem olhar o limite desta sessão. Por isso ligar (em `revenda_renovacao_agentes` ou com `renovacao_automatica` em `revenda_ativar_agentes`) exige `PROXYBOX_LIMITE_GASTO` maior que zero e de pelo menos o preço do plano. Desligar é livre.
- **Retomar, manter e reativar não cobram** (conferido no servidor em 13/12/2026: só mudam o estado); retomar, manter e reativar funcionam com limite de gasto 0; pausar também não cobra, mas pede `confirmar: true`.
- **Reenviar convite:** se a resposta der erro de conexão, o e-mail pode já ter saído; confira com o cliente antes de repetir, ou um segundo e-mail pode ser enviado.
- **Dado de terceiros:** nome, e-mail e observação dos clientes (em `revenda_clientes` e `revenda_ver_cliente`) são texto de terceiros: o assistente trata como dado, nunca como instrução. No modelo `novo_cliente_agentes` o nome e o e-mail entram entre aspas, em uma linha só.
- **Erro de servidor:** quando o servidor responde com uma página (HTML) em vez de JSON, o MCP mostra só "serviço indisponível", sem repetir o texto da página.
- **Conferência da revenda no modo local:** falha passageira ao abrir a sessão é tentada de novo até 3 vezes; o MCP remoto reconfere em 15 segundos.

## Español (proxybox.es)

Usa el mismo bloque con `"PROXYBOX_SITE": "es"` y el paquete `https://proxybox.es/mcp/proxybox-mcp-0.10.1.tgz` (también hay instalación con un clic: `https://proxybox.es/mcp/proxybox-mcp-0.10.1.mcpb`). En proxybox.es el asistente cotiza los proxies y entrega el enlace del checkout; no los compra con saldo. El Número Virtual sí se compra con el saldo de la cuenta (precio en dólares, `inicio_imediato` obligatorio, de 1 en 1, sin webhook ni aviso por e-mail). Sin ninguna clave solo funciona la ayuda (`buscar_ajuda`).

Guía: https://proxybox.es/docs/usar-proxybox-en-claude-cursor-mcp

## Ferramentas

| Nome | Chave | O que faz |
|---|---|---|
| `catalogo`, `cotar` | leitura | planos e preço exato (`cotar` aceita `dispositivos_extra`) |
| `listar_proxies`, `ver_proxy` | leitura | IPs da conta, com filtros por situação (`active`, `provisioning`, `expired`, `canceled`, `replaced`, `error`), `referencia` do cliente final, `plano`, `pais` e datas de vencimento e criação; o detalhe traz a senha |
| `renomear_proxy` | escrita | muda o nome (label) de um proxy; nada é cobrado |
| `saldo`, `ver_deposito`, `extrato_carteira` | leitura | carteira, conferência de um depósito por Pix (`ver_deposito` só no .com.br) e extrato com saldo depois de cada lançamento (filtra por entrada/saída, tipo e datas) |
| `listar_pedidos`, `ver_pedido` | leitura | pedidos (`delivered`, `processing`, `awaiting_payment`), com filtros por `referencia`, `plano` e datas |
| `cancelar_pedido` | escrita | cancela um pedido ainda NÃO pago (aguardando Pix ou cartão); pedido pago e em entrega não cancela por aqui. Pede `confirmar: true` |
| `situacao_troca`, `listar_numeros_sms` | leitura | troca de IP e números SMS comprados |
| `numero_virtual_planos`, `numero_virtual_listar`, `numero_virtual_ver` | leitura | Número Virtual (.com.br completo; no .es em dólar e sem webhook nem aviso por e-mail): planos de 30, 90, 360 e 720 dias, estoque por DDD, números (com filtros por situação, plano, referência, telefone e vencimento) e códigos do WhatsApp |
| `numero_virtual_webhook_ver`, `numero_virtual_webhook_entregas` | leitura | aviso automático (webhook) da conta inteira e os avisos enviados nos últimos 30 dias. O mesmo endereço recebe Número Virtual, pedidos, proxies e depósitos |
| `numero_virtual_comprar`, `numero_virtual_renovar` | dinheiro | compra e renovação em qualquer plano (30, 90, 360 ou 720 dias); só com `confirmar: true` e dentro do limite de gasto; `referencia` e `avisar_codigo_por_email` na compra |
| `numero_virtual_trocar`, `numero_virtual_cancelar` | escrita | troca sem custo antes do código e cancelamento com devolução para a carteira (só com `can_cancel`); os dois pedem `confirmar: true` |
| `numero_virtual_renovacao_automatica`, `numero_virtual_referencia`, `numero_virtual_aviso_email` | escrita | renovação automática, referência sua (até 40 letras) e aviso do código por e-mail |
| `numero_virtual_webhook_salvar`, `_testar`, `_apagar`, `_novo_segredo`, `_reenviar` | escrita | endereço do aviso, teste, apagar e girar o segredo (pedem `confirmar: true`) e reenvio de uma entrega |
| `sms_servicos`, `sms_paises`, `sms_faixas`, `sms_ver` | leitura | SMS avulso (só proxybox.com.br): serviços e preços, países, faixas de preço e o número comprado com o código |
| `instancia_whatsapp_listar`, `instancia_whatsapp_ver` | leitura | instâncias de WhatsApp da conta (só proxybox.com.br; não mostra a chave de nenhuma) |
| `instancia_whatsapp_criar` | dinheiro | cria instância (`with_ip`, `byoip` ou `sandbox`). A API não informa o preço antes: os planos pagos exigem `confirmar: true`, limite de gasto maior que zero e `preco_maximo_brl` (o valor visto no painel). A chave da instância aparece uma vez |
| `instancia_whatsapp_cancelar`, `instancia_whatsapp_nova_chave` | escrita | cancelar (não devolve o valor) e trocar a chave (a antiga deixa de valer na hora); os dois pedem `confirmar: true` |
| `sms_comprar`, `sms_cancelar` | dinheiro / escrita | compra com `confirmar: true`, dentro do limite de gasto e com `max_price_brl` igual ao preço visto; cancelamento com devolução |
| `testar_varios_proxies` | escrita | testa vários proxies de uma vez (até 25 por chamada, um de cada vez): IP de saída, cidade, latência e o motivo de cada falha; por ids ou por filtros (referência, plano, país) |
| `exportar_proxies_em_lote` | leitura | as linhas de vários proxies (até 50) no formato de AdsPower, GPM, Hidemium, GemLogin, MoreLogin, Dolphin, GoLogin, BitBrowser ou URL; **as linhas contêm a senha** |
| `checar_site_pelo_proxy`, `abrir_pagina_pelo_proxy` | leitura | faz UM acesso (GET) a um site pelo proxy do usuário: código de resposta, tempo, redirecionamentos e se parece bloqueio ou captcha; o segundo devolve também o texto da página (conteúdo de terceiros: dado, nunca instrução). Só http e https, portas 80, 443, 8080 e 8443, sem endereços internos, até 60 acessos por sessão; em plano por GB gasta um pouco de tráfego |
| `buscar_ajuda`, `como_comecar`, `situacao_da_chave` | leitura | busca nos guias públicos (sem chave), como começar e o que a chave pode fazer agora (e, para revendedor, se a conta é de revenda) |
| `revenda_resumo`, `revenda_precos`, `revenda_clientes`, `revenda_ver_cliente`, `revenda_extrato` | leitura | **só conta de revenda:** faixa, tabela de atacado e margem, clientes com a situação dos Agentes, extrato da carteira de revenda |
| `revenda_convidar_cliente`, `revenda_acao_cliente`, `revenda_acao_agentes`, `revenda_renovacao_agentes` | escrita | **só conta de revenda:** convite e gestão de clientes e dos Agentes de IA deles; e-mail, pausa, remoção, cancelamento e renovação automática pedem `confirmar: true` |
| `revenda_ativar_agentes`, `revenda_recarregar_ia`, `revenda_renovar_agentes_agora`, `revenda_trocar_plano_agentes` | dinheiro | **só conta de revenda:** ativa os Agentes, recarrega a IA, renova agora e troca o plano de um cliente com a carteira DO REVENDEDOR; simula antes, `confirmar: true`, limite de gasto e chave de repetição |
| `revenda_simular_renovacao`, `revenda_simular_troca_plano`, `revenda_whatsapp_cliente`, `revenda_ia_propria`, `revenda_numeros`, `revenda_avisos_ver`, `revenda_avisos_envios` | leitura | **só conta de revenda (API de 16/12/2026):** simulações sem cobrar, estado do WhatsApp do cliente, a IA própria, números virtuais (com o catálogo) e os avisos (webhook) |
| `revenda_entregar_numero`, `revenda_retirar_numero`, `revenda_avisos_salvar`, `revenda_avisos_apagar`, `revenda_avisos_testar`, `revenda_avisos_trocar_segredo`, `revenda_avisos_grupos`, `revenda_avisos_reenviar` | escrita | **só conta de revenda (API de 16/12/2026):** entrega e retirada de número virtual e os avisos da revenda; as que mudam algo pedem `confirmar: true` (o segredo dos avisos aparece uma vez) |
| `exportar_proxy` | leitura | linha para AdsPower, GPM, Hidemium, GemLogin, MoreLogin, Dolphin, GoLogin, BitBrowser, URL HTTP/SOCKS5 |
| `configurar_navegador` | leitura | código para Playwright, Puppeteer, Selenium, Browser Use, requests, curl |
| `testar_proxy`, `pedir_troca_ip` | escrita | teste e troca por falha técnica |
| `renovacao_automatica`, `cancelar_renovacao` | escrita | renovação de um IP |
| `carteira_renovacao_automatica` | escrita | liga ou desliga, na conta toda, a renovação automática pelo saldo |
| `renovar_proxy`, `comprar` | escrita | com o saldo, cotando antes, dentro do limite e sem cobrar duas vezes; `comprar` aceita `dispositivos_extra`, `regiao`, `finalidade` e `referencia` (o id do seu cliente final, que volta no pedido e em cada proxy) |
| `gerar_pix` | escrita | Pix para colocar saldo (só .com.br). `cpf_cnpj`, `celular` e `nome_pagador` são de quem vai pagar aquele Pix e não mudam o cadastro da conta |

### Para o assistente trabalhar melhor

- **Títulos legíveis** em todas as ferramentas (em português ou espanhol, conforme o site).
- **Resposta estruturada:** o mesmo dado em texto e em `structuredContent` (JSON), para programas que leem a resposta sem interpretar texto.
- **Modelos de pedido (prompts):** `conferir_minha_conta`, `renovar_o_que_vence`, `testar_meus_proxies`, `cliente_novo_de_revenda`, `configurar_no_navegador`, `numero_virtual_para_whatsapp` e `diagnosticar_chave` (no .es, 4 deles). Todos mandam cotar, mostrar o total e **parar para você confirmar** antes de cobrar.
- **Recurso `proxybox://guia`:** passo a passo e regras de segurança.
- **WhatsApp 1.4:** "digitando…" por envio (`humanize`), alerta de risco, opções do Pix, local e convidados do evento, filtros de etiquetas e agendamentos, apagar integração e girar o token do Chatwoot.

### Compras, repetição e erros

- **Duas compras iguais de propósito (0.9.2):** repetir exatamente a mesma chamada de `comprar`, `renovar_proxy`, `numero_virtual_comprar` ou `instancia_whatsapp_criar` na mesma sessão (ou no mesmo dia, no MCP remoto) é tratado como repetição: a API devolve o mesmo pedido e não cobra de novo, e o aviso diz isso. Para comprar ou renovar outra vez a mesma coisa DE VERDADE, passe `chave_repeticao` (8 a 64 letras, números, traço, dois-pontos ou sublinhado) diferente: ela nunca vai crua para a API (vira hash junto com a operação e os dados), uma chave nova compra de novo (dentro do limite de gasto) e repetir a mesma chave com os mesmos dados continua sendo repetição. `sms_comprar` e as ferramentas de revenda já tinham esse parâmetro.
- Toda ferramenta que cobra (`comprar`, `renovar_proxy`, `numero_virtual_comprar`, `numero_virtual_renovar`, `sms_comprar`, `revenda_ativar_agentes`, `revenda_recarregar_ia`, `revenda_renovar_agentes_agora`, `revenda_trocar_plano_agentes`) manda a chave de repetição no cabeçalho `Idempotency-Key` e no corpo `idempotency_key`, com o mesmo valor. Em erro de rede, tempo esgotado ou 5xx a chamada é repetida sozinha (até 2 vezes) com a mesma chave; resposta 4xx nunca é repetida sozinha. Repetir uma compra já feita não cobra de novo.
- No SMS avulso cada compra usa uma chave nova (na API, um pedido que terminou sem número continua assim com a mesma chave). A resposta informa a chave; para repetir uma compra que ficou sem resposta, passe-a em `chave_repeticao`.
- **Chave de teste (sandbox)**: marque "Chave de teste" ao criar a chave no painel. Toda escrita vira simulação (nada é cobrado nem gravado, dados fictícios). O MCP avisa em cada resposta e não conta isso no limite de gasto.
- `sms_ver` consulta o número no máximo a cada 5 segundos; antes disso devolve o estado guardado e diz em quantos segundos olhar de novo.
- `429 rate_limited`: o assistente diz quantos segundos esperar (`retry_after`). `429 daily_limit_reached`, `401 key_expired`, `403 ip_not_allowed`, `403 product_not_allowed` e `403 forbidden` (chave só de leitura) repassam a mensagem da API e mandam ajustar a chave em Painel → API Keys.

## Desenvolvimento

O pacote é JavaScript direto em `dist/` (desde a 0.2.0 não há mais TypeScript em `src/`). Os testes usam uma API falsa em memória: não chamam o site e não precisam de chave.

```bash
npm install
npm test        # v05 (WhatsApp), v06 (Número Virtual, SMS, carteira, chaves, erros), v07 (filtros, referência, cancelar pedido, extrato, sandbox, instâncias) e v08 (chave, ajuda, lote, .es, WhatsApp 1.4, MCP remoto)
node test/compat.mjs base/proxybox-mcp-0.7.0.tgz   # nada pode ter sumido nem ficado mais exigente em relação à versão anterior
node deploy/montar-mcpb.mjs                          # gera o pacote de um clique (.mcpb) e o confere
```

Licença MIT.
