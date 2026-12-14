/**
 * Formatos de proxy para ferramentas e navegadores.
 *
 * As linhas seguem exatamente as do painel da ProxyBox (Proxy::line e
 * Antidetect\ToolFormats no site), para o cliente receber pelo MCP o mesmo
 * texto que receberia ao exportar no painel.
 */
const bareHost = (host) => host.replace(/^\[|\]$/g, '');
const isIpv6 = (host) => bareHost(host).includes(':');
const enc = (v) => encodeURIComponent(v ?? '');
function parts(p) {
    const socksOnly = !p.http_port && !!p.socks5_port;
    const port = String(p.http_port || p.socks5_port || '');
    const socksPort = String(p.socks5_port || p.http_port || '');
    const host = bareHost(p.host);
    const hostInColons = isIpv6(host) ? `[${host}]` : host;
    const hostInUrl = isIpv6(host) ? `[${host}]` : host;
    const user = p.username ?? '';
    const pass = p.password ?? '';
    const auth = user !== '' || pass !== '';
    return { socksOnly, port, socksPort, host, hostInColons, hostInUrl, user, pass, auth };
}
export const EXPORT_FORMATS = [
    'host_porta',
    'url_http',
    'url_socks5',
    'usuario_arroba_host',
    'adspower',
    'gpm',
    'hidemium',
    'gemlogin',
    'morelogin',
    'dolphin',
    'gologin',
    'bitbrowser',
];
export function exportLine(p, format) {
    const x = parts(p);
    const authUrl = x.auth ? `${enc(x.user)}:${enc(x.pass)}@` : '';
    const authColons = x.auth ? `:${x.user}:${x.pass}` : '';
    switch (format) {
        case 'url_http':
            return `${x.socksOnly ? 'socks5' : 'http'}://${authUrl}${x.hostInUrl}:${x.port}`;
        case 'url_socks5':
            return `socks5://${authUrl}${x.hostInUrl}:${x.socksPort}`;
        case 'usuario_arroba_host':
            return `${x.auth ? `${x.user}:${x.pass}@` : ''}${x.host}:${x.port}`;
        case 'adspower':
            return JSON.stringify({
                proxy_soft: 'other',
                proxy_type: x.socksOnly ? 'socks5' : 'http',
                proxy_host: x.host,
                proxy_port: x.port,
                proxy_user: x.user,
                proxy_password: x.pass,
            });
        case 'gpm':
            return x.socksOnly
                ? `socks5://${x.hostInColons}:${x.port}${x.auth ? `${authColons}:False` : ''}`
                : `${x.hostInColons}:${x.port}${authColons}`;
        case 'hidemium':
            return [x.socksOnly ? 'SOCKS5' : 'HTTP', x.host, x.port, ...(x.auth ? [x.user, x.pass] : [])].join('|');
        case 'gemlogin':
        case 'morelogin':
            return `${x.socksOnly ? 'socks5' : 'http'}://${x.hostInColons}:${x.port}${authColons}`;
        // AdsPower (importação em massa), Dolphin Anty, GoLogin e BitBrowser aceitam host:porta:usuário:senha.
        case 'dolphin':
        case 'gologin':
        case 'bitbrowser':
        case 'host_porta':
        default:
            return `${x.host}:${x.port}${authColons}`;
    }
}
export const BROWSER_TARGETS = ['playwright_python', 'playwright_node', 'puppeteer', 'selenium_python', 'browser_use', 'requests', 'curl', 'variaveis_ambiente'];
/** Trecho de código pronto, com o proxy do cliente já preenchido. */
export function browserSnippet(p, target) {
    const x = parts(p);
    const scheme = x.socksOnly ? 'socks5' : 'http';
    const server = `${scheme}://${x.hostInUrl}:${x.port}`;
    const url = exportLine(p, 'url_http');
    const q = (s) => JSON.stringify(s);
    switch (target) {
        case 'playwright_python':
            return [
                'from playwright.sync_api import sync_playwright',
                '',
                'with sync_playwright() as p:',
                `    browser = p.chromium.launch(proxy={"server": ${q(server)}, "username": ${q(x.user)}, "password": ${q(x.pass)}})`,
                '    page = browser.new_page()',
                '    page.goto("https://api.ipify.org")',
                '    print(page.inner_text("body"))',
                '    browser.close()',
            ].join('\n');
        case 'playwright_node':
            return [
                "import { chromium } from 'playwright'",
                '',
                `const browser = await chromium.launch({ proxy: { server: ${q(server)}, username: ${q(x.user)}, password: ${q(x.pass)} } })`,
                'const page = await browser.newPage()',
                "await page.goto('https://api.ipify.org')",
                "console.log(await page.innerText('body'))",
                'await browser.close()',
            ].join('\n');
        case 'puppeteer':
            return [
                "import puppeteer from 'puppeteer'",
                '',
                `const browser = await puppeteer.launch({ args: [${q(`--proxy-server=${server}`)}] })`,
                'const page = await browser.newPage()',
                `await page.authenticate({ username: ${q(x.user)}, password: ${q(x.pass)} })`,
                "await page.goto('https://api.ipify.org')",
                "console.log(await page.evaluate(() => document.body.innerText))",
                'await browser.close()',
            ].join('\n');
        case 'selenium_python':
            return [
                '# Selenium não aceita usuário e senha no --proxy-server; o selenium-wire resolve.',
                '# pip install selenium-wire',
                'from seleniumwire import webdriver',
                '',
                `opts = {"proxy": {"http": ${q(url)}, "https": ${q(url)}}}`,
                'driver = webdriver.Chrome(seleniumwire_options=opts)',
                'driver.get("https://api.ipify.org")',
                'print(driver.find_element("tag name", "body").text)',
                'driver.quit()',
            ].join('\n');
        case 'browser_use':
            return [
                '# pip install browser-use',
                'from browser_use import Agent, BrowserProfile',
                '',
                `profile = BrowserProfile(proxy={"server": ${q(server)}, "username": ${q(x.user)}, "password": ${q(x.pass)}})`,
                '# agent = Agent(task="...", llm=..., browser_profile=profile)',
            ].join('\n');
        case 'requests':
            return [
                'import requests',
                '',
                `proxies = {"http": ${q(url)}, "https": ${q(url)}}`,
                'print(requests.get("https://api.ipify.org", proxies=proxies, timeout=30).text)',
            ].join('\n');
        case 'curl':
            return `curl -x ${x.socksOnly ? url.replace(/^socks5:/, 'socks5h:') : url} https://api.ipify.org`;
        case 'variaveis_ambiente':
        default:
            return [`HTTP_PROXY=${url}`, `HTTPS_PROXY=${url}`, `PROXY_HOST=${x.host}`, `PROXY_PORT=${x.port}`, `PROXY_USER=${x.user}`, `PROXY_PASS=${x.pass}`].join('\n');
    }
}
