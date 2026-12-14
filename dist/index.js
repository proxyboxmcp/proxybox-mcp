#!/usr/bin/env node
/**
 * Entrada do comando `proxybox-mcp` (npx, bin). Toda a lógica fica em server.js e remote.js,
 * para os testes poderem importar sem subir o servidor.
 *
 *   proxybox-mcp                       servidor local (stdio), o que o Claude Desktop, o Cursor e o VS Code usam
 *   proxybox-mcp --http [--port N]     servidor remoto (HTTP), para hospedar um endereço https próprio
 *   proxybox-mcp --version | --help
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ApiError } from './api.js';
import { TEXTS } from './i18n.js';
import { VERSION, configFromEnv, createServer } from './server.js';
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const HELP = `proxybox-mcp ${VERSION} — MCP da ProxyBox (proxies, Número Virtual, SMS, WhatsApp)

Uso:
  proxybox-mcp                    servidor local (stdio), lê as variáveis de ambiente
  proxybox-mcp --http             servidor remoto em http://127.0.0.1:8787/mcp (chave no cabeçalho Authorization)
      --port N     porta (padrão 8787, ou a variável PORT)
      --host H     endereço (padrão 127.0.0.1; ponha HTTPS na frente com nginx ou Cloudflare Tunnel)
  proxybox-mcp --version

Variáveis (modo local): PROXYBOX_TOKEN, PROXYBOX_SITE (br|es), PROXYBOX_LIMITE_GASTO, PROXYBOX_WHATSAPP_KEY.
Sem nenhuma chave, só a ajuda (buscar_ajuda, como_comecar) fica ativa.
Guia: https://proxybox.com.br/docs/usar-proxybox-no-claude-cursor-mcp`;
async function main() {
    if (flag('--version') || flag('-v') || flag('--versao')) {
        console.log(VERSION);
        return;
    }
    if (flag('--help') || flag('-h') || flag('--ajuda')) {
        console.log(HELP);
        return;
    }
    if (flag('--http')) {
        const { startRemote } = await import('./remote.js');
        const port = Number(opt('--port', process.env.PORT ?? '8787'));
        const host = opt('--host', process.env.HOST ?? '127.0.0.1');
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
            console.error('[proxybox-mcp] porta inválida.');
            process.exit(1);
        }
        // Um erro solto numa chamada não pode derrubar o servidor de todo mundo: registra (sem dados) e segue.
        process.on('unhandledRejection', (e) => console.error(`[proxybox-mcp] erro não tratado: ${String(e?.code ?? e?.name ?? 'erro')}`));
        process.on('uncaughtException', (e) => console.error(`[proxybox-mcp] erro não capturado: ${String(e?.code ?? e?.name ?? 'erro')}`));
        const r = await startRemote({ port, host });
        console.error(`[proxybox-mcp] ${VERSION} remoto pronto em http://${host}:${r.port}/mcp (POST, com Authorization: Bearer <chave>) · saúde em /health`);
        const stop = () => { r.close().then(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
        process.on('SIGINT', stop);
        process.on('SIGTERM', stop);
        return;
    }
    let cfg;
    try {
        cfg = configFromEnv(process.env, { requireToken: false });
    }
    catch (e) {
        console.error(`[proxybox-mcp] ${e.message}`);
        process.exit(1);
    }
    try {
        const { server, tools, canWrite, keyInfo, helpOnly } = await createServer(cfg);
        await server.connect(new StdioServerTransport());
        const proxies = helpOnly ? 'sem chave (só a ajuda)' : cfg.token ? (keyInfo.sandbox ? 'CHAVE DE TESTE (escrita simulada)' : canWrite ? 'proxies: leitura e escrita' : 'proxies: só leitura') : 'sem proxies';
        console.error(`[proxybox-mcp] ${VERSION} pronto · site ${cfg.site} · ${tools.length} ferramentas · ${proxies} · WhatsApp (beta): ${cfg.whatsappKey ? 'chave definida' : 'sem chave'}`);
    }
    catch (e) {
        if (e instanceof ApiError && e.status === 401) {
            const m = TEXTS[cfg.site].msg;
            console.error(`[proxybox-mcp] ${e.code === 'key_expired' ? m.keyExpired(e.body?.message) : m.unauthenticated}`);
        }
        else {
            console.error(`[proxybox-mcp] ${e.message}`);
        }
        process.exit(1);
    }
}
void main();
