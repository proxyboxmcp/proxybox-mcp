/**
 * Ferramentas de WhatsApp do proxybox-mcp (BETA).
 *
 * Cada ferramenta corresponde a UMA operação do catálogo da API de WhatsApp v1.1
 * (documentation/api-whatsapp-v1.1-catalogo-2026-11-10.md, seções 3 e 5) e chama a
 * API REST em PROXYBOX_WHATSAPP_BASE (padrão https://proxybox.com.br/api/whatsapp/v1)
 * com o cabeçalho `apikey` vindo de PROXYBOX_WHATSAPP_KEY.
 *
 * Regras:
 *  - quem ENVIA ou ALTERA exige `confirm: true`; sem isso nada é chamado e a
 *    resposta pede a confirmação do usuário;
 *  - não existe ferramenta de envio em massa: `to` é um destinatário só;
 *  - mídia: `media_url` (https) ou `media_path` (arquivo local que o usuário
 *    informou; só dentro da pasta atual ou da home, sem links para fora e sem
 *    arquivos ocultos), enviada como base64;
 *  - a chave nunca aparece em saída; 429 é repetido no máximo 1 vez.
 */
import { randomUUID } from 'node:crypto';
import { constants as fsc } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
export const WA_DEFAULT_BASE = 'https://proxybox.com.br/api/whatsapp/v1';
export const WA_MAX_AUTO_WAIT_S = 30;
const MB = 1024 * 1024;
/** Tetos do catálogo (seção 2.1). */
export const MEDIA_LIMITS = {
    image: { max: 10 * MB, ext: { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' } },
    video: { max: 16 * MB, ext: { mp4: 'video/mp4', '3gp': 'video/3gpp', mov: 'video/quicktime', webm: 'video/webm' } },
    audio: { max: 16 * MB, ext: { ogg: 'audio/ogg', opus: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', amr: 'audio/amr', webm: 'audio/webm' } },
    document: { max: 25 * MB, ext: null },
    sticker: { max: 1 * MB, ext: { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' } },
};
const BLOCKED_DOC_EXT = new Set([
    'exe', 'dll', 'bat', 'cmd', 'com', 'scr', 'msi', 'sh', 'bash', 'zsh', 'ps1', 'vbs', 'js', 'mjs', 'jar', 'apk', 'app', 'html', 'htm', 'xhtml', 'svg', 'php', 'py', 'pl', 'rb', 'so', 'dylib', 'bin', 'elf',
]);
const DOC_MIME = {
    pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', json: 'application/json', zip: 'application/zip',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', mp3: 'audio/mpeg', mp4: 'video/mp4', xml: 'application/xml', md: 'text/markdown',
};
/** Erro de uso (entrada ruim ou recusa local): vira resposta clara, nunca exceção para o agente. */
export class WaLocalError extends Error {
}
// ——— texto bilíngue ———
const pb = (pt, en) => `${pt} / ${en}`;
const BETA = '[beta] ';
/** Operações provadas em aparelho real (10–12/11/2026): as "stable" do catalog.dump.json mais as que a prova de 10–12/11 cobriu (link como texto, não perturbe, aprovação, agendamento, etiquetas, eventos, atividade/métricas, ajustes). Todas as outras são beta. send.interactive fica beta (só os botões foram provados). */
export const STABLE_OPS = new Set(["contact.block", "contact.unblock", "contact.blocklist", "message.pin", "send.event", "send.pix", "profile.about", "community.create", "community.link", "community.groups", "group.member_add_mode", "group.member_label", "presence.subscribe", "activity.list", "approvals.get", "approvals.list", "chat.list", "chat.messages", "chat.typing", "contact.avatar", "contact.info", "contact.list", "events.ack", "events.list", "group.list", "instance.settings.get", "instance.settings.set", "label.assign", "label.chats", "label.create", "label.delete", "label.list", "label.unassign", "message.download", "message.edit", "message.reaction", "message.read", "message.revoke", "metrics.get", "optout.add", "optout.list", "optout.remove", "profile.privacy", "schedule.cancel", "schedule.get", "schedule.list", "send.audio", "send.contact", "send.document", "send.forward", "send.image", "send.link", "send.location", "send.poll", "send.sticker", "send.text"]);
const STATUS_WARN = 'ATENÇÃO MÁXIMA: o status vai para TODOS os contatos que têm este número; envia mensagem real e não dá para escolher quem vê. Só funciona se o dono ligou status_enabled nos ajustes. Chame com confirm=true só depois do usuário aprovar o texto/mídia e entender isso / WARNING: a status goes to ALL contacts of this number; real message; only works if status_enabled is on; use confirm=true only after the user approves and understands.';
const SECRET_KEY = /(secret|token|api_?key|password|access_key|signature|authorization)/i;
const SECRET_OK = /(_header|_last4|_hint|_set)$/i;
const isSecretKey = (k) => SECRET_KEY.test(k) && !SECRET_OK.test(k);
const WARN = 'ATENÇÃO: envia mensagem real (ação real no WhatsApp); só chame com confirm=true depois que o usuário aprovar destino e conteúdo / WARNING: sends a real message (real WhatsApp action); call with confirm=true only after the user approves target and content.';
// ——— peças de schema ———
const str = (min, max) => z.string().min(min).max(max);
const TO = str(5, 80).describe(pb('Destinatário ÚNICO: telefone com DDI (5547999999999) ou JID/grupo (…@g.us)', 'SINGLE recipient: phone with country code or JID/group (…@g.us)'));
const CHAT = str(3, 128).describe(pb('Conversa: telefone com DDI ou JID (…@s.whatsapp.net, …@g.us)', 'Chat: phone with country code or JID'));
const MSG_ID = str(1, 128).describe(pb('ID da mensagem', 'Message id'));
const REPLY = str(1, 128).optional().describe(pb('ID da mensagem a responder', 'Message id to reply to'));
const MENTIONS = z.array(str(1, 40)).max(50).optional().describe(pb('Telefones a mencionar (ou "everyone")', 'Phones to mention (or "everyone")'));
const CAPTION = str(0, 1024).optional().describe(pb('Legenda (até 1024)', 'Caption (max 1024)'));
const SCHEDULE = str(10, 40).optional().describe(pb('Agendar UMA mensagem: data ISO 8601 futura (até 30 dias), ex. 2026-11-12T09:00:00-03:00; mídia só por media_url', 'Schedule ONE message: future ISO 8601 date (up to 30 days); media only via media_url'));
const HTTPS_URL = str(9, 2048).regex(/^https:\/\//i, 'https');
const mediaShape = (what) => ({
    media_url: HTTPS_URL.optional().describe(pb(`Link https público ${what}`, `Public https link ${what}`)),
    media_path: str(1, 1024).optional().describe(pb(`Caminho de arquivo local ${what} que o USUÁRIO informou (dentro da pasta atual ou da home)`, `Local file path ${what} that the USER gave (inside current dir or home)`)),
});
const BOOL = (pt, en) => z.boolean().describe(pb(pt, en));
const GROUP = str(3, 128).describe(pb('ID do grupo (…@g.us)', 'Group id (…@g.us)'));
const PARTICIPANTS = (max = 50) => z.array(str(5, 80)).min(1).max(max).describe(pb(`Telefones/JIDs dos participantes (até ${max})`, `Participant phones/JIDs (max ${max})`));
const PHONE = str(5, 80).describe(pb('Telefone com DDI', 'Phone with country code'));
/** Obrigatório no schema, mas, se vier ausente, vira false e a ferramenta responde pedindo a confirmação. */
const CONFIRM = z
    .preprocess((v) => (v === undefined ? false : v), z.boolean())
    .describe(pb('OBRIGATÓRIO: true somente depois do usuário aprovar; sem isso nada é executado', 'REQUIRED: true only after the user approved; otherwise nothing runs'));
const INT = (min, max) => z.number().int().min(min).max(max);
const sendBase = { to: TO };
const mediaKind = (kind, extra = {}) => ({ kind, ...extra });
/**
 * Tabela de ferramentas. Campos:
 *  name/op      nome MCP e operação do catálogo
 *  cat          send | act | lookup | admin | read
 *  http         [método, caminho] (seção 5 do catálogo; {x} vem dos parâmetros)
 *  confirm      exige confirm:true
 *  rename       parâmetro público -> campo do corpo/consulta na API
 *  media        { kind, required } (resolve media_url/media_path -> `media`)
 *  hint         annotations do MCP
 */
const D = [];
const add = (def) => D.push(def);
const READ = { readOnlyHint: true, openWorldHint: true };
const ACT = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
const SEND = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const DESTR = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };
// ——— conta ———
add({ name: 'whatsapp_instance', op: 'instance', cat: 'read', http: ['GET', '/instance'], hint: READ, describe: 'instance', desc: pb('Mostra o estado do número de WhatsApp (conectado?), limites, uso de hoje, sinal do número e se há passkey.', 'Shows the WhatsApp number state (connected?), limits, today usage, number signal and passkey status.'), shape: {} });
add({ name: 'whatsapp_health', op: 'instance.health', cat: 'read', http: ['GET', '/health'], hint: READ, desc: pb('Confere se o número está conectado e respondendo de verdade.', 'Checks that the number is connected and truly responding.'), shape: {} });
// ——— 8.1 pareamento e controle da instância (adendo §8) ———
add({
    name: 'whatsapp_instance_qr', op: 'instance.qr', cat: 'read', http: ['GET', '/instance/qr'], hint: READ, image: true,
    desc: pb('Pega o QR para ligar o número (devolve a imagem; as_text=true devolve o base64 resumido). Só para o dono do número ler no celular.', 'Gets the QR to link the number (returns the image; as_text=true returns summarized base64). Only for the number owner to scan.'),
    shape: { as_text: z.boolean().optional().describe(pb('true se o programa não mostra imagens', 'true if the client cannot show images')) },
});
add({
    name: 'whatsapp_instance_pair_code', op: 'instance.pair_code', cat: 'act', http: ['POST', '/instance/pair-code'], hint: ACT,
    desc: pb('Gera o código de 8 letras para ligar o número sem QR ("conectar com número de telefone" no celular).', 'Generates the 8-character code to link the number without a QR ("link with phone number" on the phone).'),
    shape: { phone: str(5, 80).describe(pb('Telefone do número que será ligado, com DDI', 'Phone of the number to link, with country code')) },
});
add({
    name: 'whatsapp_instance_restart', op: 'instance.restart', cat: 'act', http: ['POST', '/instance/restart'], hint: ACT,
    desc: pb('Reconecta o número (reinicia a conexão; não desconecta o aparelho). Limite: 5 por minuto.', 'Reconnects the number (restarts the connection; does not unlink the device). Limit: 5 per minute.'),
    shape: {},
});
add({
    name: 'whatsapp_instance_logout', op: 'instance.logout', cat: 'act', confirm: true, sendConfirm: true, http: ['POST', '/instance/logout'], hint: DESTR,
    desc: pb('DESCONECTA o número do WhatsApp (precisa ler o QR de novo para voltar). Limite: 3 por hora.', 'UNLINKS the number from WhatsApp (a new QR scan is needed to return). Limit: 3 per hour.'),
    shape: {},
});
// ——— 8.2 lista "não perturbe" ———
add({ name: 'whatsapp_optout_list', op: 'optout.list', cat: 'read', http: ['GET', '/optout'], hint: READ, desc: pb('Lista os telefones da lista "não perturbe" (envios para eles são bloqueados).', 'Lists phones on the do-not-disturb list (sends to them are blocked).'), shape: { limit: INT(1, 100).optional(), offset: INT(0, 100000).optional() } });
add({ name: 'whatsapp_optout_add', op: 'optout.add', cat: 'act', confirm: true, http: ['POST', '/optout'], hint: ACT, desc: pb('Põe um telefone na lista "não perturbe": nenhum envio vai para ele.', 'Adds a phone to the do-not-disturb list: nothing will be sent to it.'), shape: { phone: PHONE, reason: str(0, 200).optional().describe(pb('Motivo curto', 'Short reason')) } });
add({ name: 'whatsapp_optout_remove', op: 'optout.remove', cat: 'act', confirm: true, http: ['DELETE', '/optout/{phone}'], hint: DESTR, desc: pb('Tira um telefone da lista "não perturbe": ele volta a poder receber envios.', 'Removes a phone from the do-not-disturb list: it can receive sends again.'), shape: { phone: PHONE } });
// ——— 8.3 recusar chamadas ———
add({ name: 'whatsapp_instance_settings_get', op: 'instance.settings.get', cat: 'read', http: ['GET', '/instance/settings'], hint: READ, desc: pb('Mostra os ajustes do número (recusar chamadas automaticamente e a mensagem de resposta).', 'Shows the number settings (auto-reject calls and the reply message).'), shape: {} });
add({
    name: 'whatsapp_instance_settings_set', op: 'instance.settings.set', cat: 'act', confirm: true, http: ['PUT', '/instance/settings'], hint: ACT, needOne: ['reject_calls', 'reject_calls_message', 'delivery_mode', 'buffer_seconds', 'buffer_replace', 'status_enabled', 'api_allowlist', 'approval_mode', 'approval_ttl_hours', 'humanize', 'risk_alert'],
    desc: pb('Muda os ajustes do número: recusar chamadas, modo de recebimento (push/pull), agrupar mensagens, "digitando…" antes de cada texto, alerta de risco, status, IPs permitidos e aprovação do dono.', 'Changes number settings: call rejection, delivery mode (push/pull), message batching, status, IP allowlist and owner approval.'),
    shape: {
        reject_calls: z.boolean().optional().describe(pb('true recusa chamadas sozinho', 'true auto-rejects calls')),
        reject_calls_message: str(0, 200).nullable().optional().describe(pb('Resposta automática ao chamador (até 200); null remove', 'Automatic reply to the caller (max 200); null removes')),
        delivery_mode: z.enum(['push', 'pull', 'both']).optional().describe(pb('Como receber avisos: push (enviados ao seu endereço), pull (você consulta com whatsapp_events_list) ou both', 'How to receive events: push, pull (poll with whatsapp_events_list) or both')),
        buffer_seconds: INT(0, 30).optional().describe(pb('Junta mensagens seguidas do mesmo chat por N segundos (0 desliga)', 'Groups consecutive messages of a chat for N seconds (0 off)')),
        buffer_replace: z.boolean().optional().describe(pb('true: só o lote vai, sem os avisos individuais', 'true: only the batch is delivered, not each message')),
        status_enabled: z.boolean().optional().describe(pb('true libera whatsapp_status_*: o status vai para TODOS os contatos. Só com o usuário entendendo isso', 'true enables whatsapp_status_*: a status goes to ALL contacts. Only if the user understands')),
        api_allowlist: z.array(str(3, 64)).max(20).optional().describe(pb('Até 20 IPs/CIDR que podem usar a chave (vazio = qualquer). CUIDADO: errar o IP bloqueia você mesmo (inclusive este assistente)', 'Up to 20 IPs/CIDRs allowed to use the key (empty = any). CAREFUL: a wrong IP locks you out (including this assistant)')),
        approval_mode: z.enum(['off', 'bots', 'all']).optional().describe(pb('Aprovação do dono antes de enviar: bots, all. O assistente NÃO pode desligar (off)', 'Owner approval before sending: bots, all. The assistant may NOT turn it off')),
        approval_ttl_hours: INT(1, 72).optional().describe(pb('Prazo (horas) para aprovar', 'Hours to approve')),
        humanize: z.boolean().optional().describe(pb('true: antes de cada texto mostra "digitando…" por alguns segundos (até 8). Instâncias novas já vêm com true', 'true: shows "typing…" for a few seconds (up to 8) before each text. New instances default to true')),
        risk_alert: z.boolean().optional().describe(pb('true (padrão): avisa o dono por e-mail e no painel, no máximo uma vez por dia, quando o placar de risco chegar a "Alto risco"', 'true (default): emails and notifies the owner, at most once a day, when the risk score reaches "High risk"')),
    },
});
// ——— 3.1 enviar ———
add({
    name: 'whatsapp_send_text', op: 'send.text', cat: 'send', confirm: true, http: ['POST', '/messages/text'], hint: SEND,
    desc: pb('Envia texto (até 4096). Um destinatário por chamada.', 'Sends text (max 4096). One recipient per call.'),
    shape: { ...sendBase, text: str(1, 4096).describe(pb('Texto (1 a 4096)', 'Text (1 to 4096)')), reply_to: REPLY, mentions: MENTIONS, link_preview: z.boolean().optional().describe(pb('Só informativo', 'Informational only')), humanize: z.boolean().optional().describe(pb('true mostra "digitando…" por alguns segundos (até 8) antes de enviar; false envia direto. Sem isto vale o ajuste da instância', 'true shows "typing…" for a few seconds (up to 8) before sending; false sends right away. Without it the instance setting applies')), schedule_at: SCHEDULE },
});
add({
    name: 'whatsapp_send_image', op: 'send.image', cat: 'send', confirm: true, http: ['POST', '/messages/image'], hint: SEND, media: mediaKind('image'),
    desc: pb('Envia imagem (jpeg/png/webp/gif até 10 MB) por media_url ou media_path.', 'Sends an image (jpeg/png/webp/gif up to 10 MB) via media_url or media_path.'),
    shape: { ...sendBase, ...mediaShape('da imagem'), caption: CAPTION, view_once: BOOL('Visualização única', 'View once').optional(), hd: BOOL('Qualidade HD', 'HD quality').optional(), reply_to: REPLY, mentions: MENTIONS, schedule_at: SCHEDULE },
});
add({
    name: 'whatsapp_send_video', op: 'send.video', cat: 'send', confirm: true, http: ['POST', '/messages/video'], hint: SEND, media: mediaKind('video'),
    desc: pb('Envia vídeo (mp4/3gp/mov/webm até 16 MB) por media_url ou media_path.', 'Sends a video (mp4/3gp/mov/webm up to 16 MB) via media_url or media_path.'),
    shape: { ...sendBase, ...mediaShape('do vídeo'), caption: CAPTION, view_once: BOOL('Visualização única', 'View once').optional(), hd: BOOL('Qualidade HD', 'HD quality').optional(), gif: BOOL('Laço mudo (como GIF)', 'Silent loop (GIF-like)').optional(), round: BOOL('Vídeo redondo (mensagem de vídeo, sem legenda)', 'Round video note (no caption)').optional(), reply_to: REPLY, mentions: MENTIONS, schedule_at: SCHEDULE },
});
add({
    name: 'whatsapp_send_audio', op: 'send.audio', cat: 'send', confirm: true, http: ['POST', '/messages/audio'], hint: SEND, media: mediaKind('audio'),
    desc: pb('Envia áudio (até 16 MB); voice=true (padrão) manda como mensagem de voz.', 'Sends audio (up to 16 MB); voice=true (default) sends as a voice message.'),
    shape: { ...sendBase, ...mediaShape('do áudio'), voice: BOOL('Mensagem de voz (padrão true)', 'Voice message (default true)').optional(), reply_to: REPLY, schedule_at: SCHEDULE },
});
add({
    name: 'whatsapp_send_document', op: 'send.document', cat: 'send', confirm: true, http: ['POST', '/messages/document'], hint: SEND, media: mediaKind('document'),
    desc: pb('Envia documento (até 25 MB; sem executável/script/HTML) por media_url ou media_path.', 'Sends a document (up to 25 MB; no executables/scripts/HTML) via media_url or media_path.'),
    shape: { ...sendBase, ...mediaShape('do documento'), filename: str(1, 255).optional().describe(pb('Nome do arquivo exibido', 'Displayed file name')), caption: CAPTION, reply_to: REPLY, mentions: MENTIONS, schedule_at: SCHEDULE },
});
add({
    name: 'whatsapp_send_sticker', op: 'send.sticker', cat: 'send', confirm: true, http: ['POST', '/messages/sticker'], hint: SEND, media: mediaKind('sticker'),
    desc: pb('Envia figurinha (webp/png/jpg/gif até 1 MB).', 'Sends a sticker (webp/png/jpg/gif up to 1 MB).'),
    shape: { ...sendBase, ...mediaShape('da figurinha'), schedule_at: SCHEDULE },
});
add({
    name: 'whatsapp_send_location', op: 'send.location', cat: 'send', confirm: true, http: ['POST', '/messages/location'], hint: SEND,
    desc: pb('Envia uma localização (coordenadas; nome e endereço não são enviados).', 'Sends a location (coordinates; name and address are not sent).'),
    shape: { ...sendBase, latitude: z.number().min(-90).max(90).describe('latitude'), longitude: z.number().min(-180).max(180).describe('longitude'), name: str(0, 256).optional().describe(pb('Nome do lugar (não enviado)', 'Place name (not sent)')), address: str(0, 512).optional().describe(pb('Endereço (não enviado)', 'Address (not sent)')), schedule_at: SCHEDULE },
});
add({
    name: 'whatsapp_send_contact', op: 'send.contact', cat: 'send', confirm: true, http: ['POST', '/messages/contact'], hint: SEND,
    desc: pb('Envia um cartão de contato.', 'Sends a contact card.'),
    shape: { ...sendBase, name: str(1, 256).describe(pb('Nome do contato', 'Contact name')), phone: PHONE, schedule_at: SCHEDULE },
});
add({
    name: 'whatsapp_send_link', op: 'send.link', cat: 'send', confirm: true, http: ['POST', '/messages/link'], hint: SEND,
    desc: pb('Envia um link https com legenda opcional.', 'Sends an https link with an optional caption.'),
    shape: { ...sendBase, url: HTTPS_URL.describe(pb('Link https', 'https link')), caption: CAPTION, schedule_at: SCHEDULE },
});
add({
    name: 'whatsapp_send_poll', op: 'send.poll', cat: 'send', confirm: true, http: ['POST', '/messages/poll'], hint: SEND,
    desc: pb('Envia uma enquete (2 a 12 opções).', 'Sends a poll (2 to 12 options).'),
    shape: { ...sendBase, question: str(1, 1024).describe(pb('Pergunta', 'Question')), options: z.array(str(1, 256)).min(2).max(12).describe(pb('Opções (2 a 12)', 'Options (2 to 12)')), max_answers: INT(1, 12).optional().describe(pb('Respostas permitidas (1 até o nº de opções; padrão 1)', 'Allowed answers (1 up to option count; default 1)')), schedule_at: SCHEDULE },
});
add({
    name: 'whatsapp_send_forward', op: 'send.forward', cat: 'send', confirm: true, http: ['POST', '/messages/forward'], hint: SEND,
    desc: pb('Encaminha uma mensagem guardada para um destinatário.', 'Forwards a stored message to one recipient.'),
    shape: { to: TO, id: MSG_ID, schedule_at: SCHEDULE },
});
// ——— 3.2 ações sobre mensagens ———
const msgAction = (op, name, verb, o) => add({
    name, op, cat: 'act', http: ['POST', `/messages/{id}/${verb}`], hint: o.hint ?? ACT, rename: { to: 'chat' }, confirm: o.confirm,
    desc: o.desc, shape: { to: CHAT, id: MSG_ID, ...(o.shape ?? {}) },
});
msgAction('message.reaction', 'whatsapp_message_reaction', 'reaction', {
    confirm: true, desc: pb('Reage a uma mensagem com um emoji (vazio remove a reação).', 'Reacts to a message with an emoji (empty removes it).'),
    shape: { emoji: str(0, 16).describe(pb('Emoji; vazio remove', 'Emoji; empty removes')) },
});
msgAction('message.edit', 'whatsapp_message_edit', 'edit', {
    confirm: true, hint: DESTR, desc: pb('Edita o texto de uma mensagem sua (até 15 min depois do envio).', 'Edits the text of your own message (within 15 min of sending).'),
    shape: { text: str(1, 4096).describe(pb('Novo texto', 'New text')) },
});
msgAction('message.revoke', 'whatsapp_message_revoke', 'revoke', { confirm: true, hint: DESTR, desc: pb('Apaga uma mensagem sua para todos.', 'Deletes your message for everyone.') });
add({
    name: 'whatsapp_message_delete', op: 'message.delete', cat: 'act', confirm: true, http: ['DELETE', '/messages/{id}'], hint: DESTR, rename: { to: 'chat' },
    desc: pb('Apaga uma mensagem só para este número (não para o destinatário).', 'Deletes a message only locally for this number (not for the recipient).'),
    shape: { to: CHAT, id: MSG_ID },
});
msgAction('message.read', 'whatsapp_message_read', 'read', { desc: pb('Marca uma mensagem recebida como lida.', 'Marks a received message as read.') });
msgAction('message.played', 'whatsapp_message_played', 'played', { desc: pb('Marca um áudio/voz recebido como ouvido.', 'Marks a received audio/voice as played.') });
msgAction('message.star', 'whatsapp_message_star', 'star', { desc: pb('Destaca (estrela) uma mensagem.', 'Stars a message.') });
msgAction('message.unstar', 'whatsapp_message_unstar', 'unstar', { desc: pb('Remove a estrela de uma mensagem.', 'Unstars a message.') });
add({
    name: 'whatsapp_chat_typing', op: 'chat.typing', cat: 'act', http: ['POST', '/typing'], hint: ACT,
    desc: pb('Mostra ou para o "digitando…" numa conversa.', 'Shows or stops "typing…" in a chat.'),
    shape: { to: TO, state: z.enum(['composing', 'paused']).describe(pb('composing = digitando; paused = parou', 'composing = typing; paused = stopped')) },
});
add({
    name: 'whatsapp_presence_set', op: 'presence.set', cat: 'act', http: ['POST', '/presence'], hint: ACT,
    desc: pb('Define a presença do número: online ou offline.', 'Sets the number presence: available or unavailable.'),
    shape: { state: z.enum(['available', 'unavailable']) },
});
add({
    name: 'whatsapp_call_reject', op: 'call.reject', cat: 'act', confirm: true, http: ['POST', '/calls/reject'], hint: DESTR,
    desc: pb('Recusa uma chamada recebida.', 'Rejects an incoming call.'),
    shape: { from: str(5, 80).describe(pb('Quem está ligando (telefone/JID)', 'Caller (phone/JID)')), call_id: str(1, 128).describe('call_id') },
});
// ——— 3.3 baixar mídia ———
add({
    name: 'whatsapp_message_download', op: 'message.download', cat: 'read', http: ['GET', '/messages/{id}/media'], hint: READ, rename: { to: 'chat' }, fixedQuery: { as: 'json' }, saveable: true,
    desc: pb('Baixa a mídia de uma mensagem recebida (até 16 MB). Sem save_path devolve só os dados do arquivo, sem o conteúdo.', 'Downloads media of a received message (up to 16 MB). Without save_path returns only file metadata, not the content.'),
    shape: { to: CHAT, id: MSG_ID, save_path: str(1, 1024).optional().describe(pb('Onde salvar o arquivo (dentro da pasta atual ou da home; não sobrescreve)', 'Where to save the file (inside current dir or home; never overwrites)')) },
});
// ——— 3.4 contatos e perfil ———
add({
    name: 'whatsapp_check_numbers', op: 'contact.check', cat: 'lookup', http: ['POST', '/contacts/check'], hint: READ,
    desc: pb('Confere quais números (1 a 50) têm WhatsApp. Consulta limitada por dia.', 'Checks which numbers (1 to 50) are on WhatsApp. Daily-limited lookup.'),
    shape: { numbers: z.array(str(5, 80)).min(1).max(50).describe(pb('Telefones a conferir (1 a 50)', 'Phones to check (1 to 50)')) },
});
add({ name: 'whatsapp_contact_info', op: 'contact.info', cat: 'lookup', http: ['GET', '/contacts/{phone}'], hint: READ, desc: pb('Dados públicos de um contato (nome, recado, se é comercial).', 'Public data of a contact (name, status, business flag).'), shape: { phone: PHONE } });
add({ name: 'whatsapp_contact_avatar', op: 'contact.avatar', cat: 'lookup', http: ['GET', '/contacts/{phone}/avatar'], hint: READ, desc: pb('Link da foto de perfil de um contato (pode estar oculta).', 'Profile picture link of a contact (may be hidden).'), shape: { phone: PHONE, preview: z.boolean().optional().describe(pb('Miniatura', 'Thumbnail')) } });
add({ name: 'whatsapp_contact_business', op: 'contact.business', cat: 'lookup', http: ['GET', '/contacts/{phone}/business'], hint: READ, desc: pb('Perfil comercial de um contato (e-mail, endereço, categorias, horários).', 'Business profile of a contact (email, address, categories, hours).'), shape: { phone: PHONE } });
add({ name: 'whatsapp_contact_list', op: 'contact.list', cat: 'read', http: ['GET', '/contacts'], hint: READ, desc: pb('Lista os contatos salvos neste número.', 'Lists the contacts saved on this number.'), shape: {} });
add({ name: 'whatsapp_profile_privacy', op: 'profile.privacy', cat: 'read', http: ['GET', '/profile/privacy'], hint: READ, desc: pb('Mostra as configurações de privacidade do número.', 'Shows the number privacy settings.'), shape: {} });
add({
    name: 'whatsapp_profile_set_name', op: 'profile.set_name', cat: 'act', confirm: true, http: ['PUT', '/profile/name'], hint: ACT,
    desc: pb('Altera o nome de exibição do perfil (até 25).', 'Changes the profile display name (max 25).'),
    shape: { name: str(1, 25).describe(pb('Novo nome (até 25)', 'New name (max 25)')) },
});
add({
    name: 'whatsapp_profile_set_avatar', op: 'profile.set_avatar', cat: 'act', confirm: true, http: ['PUT', '/profile/avatar'], hint: ACT, media: mediaKind('image', { required: true }),
    desc: pb('Troca a foto do perfil (imagem até 10 MB).', 'Changes the profile picture (image up to 10 MB).'),
    shape: { ...mediaShape('da imagem') },
});
// ——— 3.5 conversas ———
add({
    name: 'whatsapp_chat_list', op: 'chat.list', cat: 'read', http: ['GET', '/chats'], hint: READ,
    desc: pb('Lista conversas do histórico guardado (somente leitura).', 'Lists chats from the stored history (read only).'),
    shape: { limit: INT(1, 100).optional(), offset: INT(0, 100000).optional(), search: str(0, 200).optional(), archived: z.boolean().optional(), label: INT(1, 1000000).optional().describe(pb('Só conversas com esta etiqueta (id)', 'Only chats with this label (id)')) },
});
add({
    name: 'whatsapp_chat_messages', op: 'chat.messages', cat: 'read', http: ['GET', '/chats/{chat}/messages'], hint: READ,
    desc: pb('Lê mensagens de uma conversa (somente leitura; filtros por data, mídia, busca).', 'Reads messages of a chat (read only; filters by date, media, search).'),
    shape: { chat: CHAT, limit: INT(1, 100).optional(), offset: INT(0, 100000).optional(), from: str(8, 40).optional().describe(pb('A partir de (ISO 8601)', 'From (ISO 8601)')), to: str(8, 40).optional().describe(pb('Até (ISO 8601)', 'To (ISO 8601)')), media_only: z.boolean().optional(), from_me: z.boolean().optional(), search: str(0, 200).optional(), id: str(3, 100).regex(/^[A-Za-z0-9_.\-]+$/).optional().describe(pb('Devolve só a mensagem com este id', 'Returns only the message with this id')) },
});
add({ name: 'whatsapp_chat_pin', op: 'chat.pin', cat: 'act', http: ['POST', '/chats/{chat}/pin'], hint: ACT, desc: pb('Fixa ou desafixa uma conversa.', 'Pins or unpins a chat.'), shape: { chat: CHAT, value: BOOL('true fixa, false desafixa', 'true pins, false unpins') } });
add({ name: 'whatsapp_chat_archive', op: 'chat.archive', cat: 'act', http: ['POST', '/chats/{chat}/archive'], hint: ACT, desc: pb('Arquiva ou desarquiva uma conversa.', 'Archives or unarchives a chat.'), shape: { chat: CHAT, value: BOOL('true arquiva, false desarquiva', 'true archives, false unarchives') } });
add({
    name: 'whatsapp_chat_disappearing', op: 'chat.disappearing', cat: 'act', confirm: true, http: ['POST', '/chats/{chat}/disappearing'], hint: ACT,
    desc: pb('Define as mensagens temporárias da conversa (0 desliga; 24 h, 7 dias, 90 dias).', 'Sets disappearing messages for the chat (0 off; 24 h, 7 days, 90 days).'),
    shape: { chat: CHAT, seconds: z.union([z.literal(0), z.literal(86400), z.literal(604800), z.literal(7776000)]).describe('0 | 86400 | 604800 | 7776000') },
});
add({ name: 'whatsapp_chat_sync_history', op: 'chat.sync_history', cat: 'act', http: ['POST', '/chats/{chat}/sync'], hint: ACT, desc: pb('Pede ao celular mais histórico de uma conversa (até 500).', 'Asks the phone for more history of a chat (up to 500).'), shape: { chat: CHAT, count: INT(1, 500).optional() } });
// ——— 3.6 grupos ———
add({ name: 'whatsapp_group_list', op: 'group.list', cat: 'read', http: ['GET', '/groups'], hint: READ, desc: pb('Lista os grupos do número (até 500).', 'Lists the groups of the number (up to 500).'), shape: {} });
add({ name: 'whatsapp_group_info', op: 'group.info', cat: 'read', http: ['GET', '/groups/{group}'], hint: READ, desc: pb('Dados de um grupo e seus participantes.', 'Group data and its participants.'), shape: { group: GROUP } });
add({
    name: 'whatsapp_group_create', op: 'group.create', cat: 'admin', confirm: true, http: ['POST', '/groups'], hint: ACT,
    desc: pb('Cria um grupo (limite diário).', 'Creates a group (daily limit).'),
    shape: { title: str(1, 100).describe(pb('Nome do grupo', 'Group name')), participants: PARTICIPANTS().optional() },
});
const partOp = (op, verb, pt, en, hint = ACT) => add({
    name: `whatsapp_group_${verb}`, op, cat: 'admin', confirm: true, http: ['POST', `/groups/{group}/participants/${verb}`], hint,
    desc: pb(pt, en), shape: { group: GROUP, participants: PARTICIPANTS() },
});
partOp('group.add', 'add', 'Adiciona participantes a um grupo (até 50 por dia).', 'Adds participants to a group (up to 50 per day).');
partOp('group.remove', 'remove', 'Remove participantes de um grupo.', 'Removes participants from a group.', DESTR);
partOp('group.promote', 'promote', 'Promove participantes a administrador.', 'Promotes participants to admin.');
partOp('group.demote', 'demote', 'Rebaixa administradores a participante.', 'Demotes admins to participant.');
add({ name: 'whatsapp_group_set_name', op: 'group.set_name', cat: 'admin', confirm: true, http: ['PUT', '/groups/{group}/name'], hint: ACT, desc: pb('Muda o nome do grupo.', 'Renames the group.'), shape: { group: GROUP, name: str(1, 100) } });
add({ name: 'whatsapp_group_set_topic', op: 'group.set_topic', cat: 'admin', confirm: true, http: ['PUT', '/groups/{group}/topic'], hint: ACT, desc: pb('Muda a descrição do grupo (vazio remove).', 'Changes the group description (empty removes).'), shape: { group: GROUP, topic: str(0, 2048).optional() } });
add({
    name: 'whatsapp_group_set_photo', op: 'group.set_photo', cat: 'admin', confirm: true, http: ['PUT', '/groups/{group}/photo'], hint: ACT, media: mediaKind('image'),
    desc: pb('Troca a foto do grupo (imagem até 10 MB) ou remove com remove=true.', 'Changes the group photo (image up to 10 MB) or removes it with remove=true.'),
    shape: { group: GROUP, ...mediaShape('da imagem'), remove: z.boolean().optional().describe(pb('true remove a foto (sem imagem)', 'true removes the photo (no image)')) },
});
add({ name: 'whatsapp_group_set_locked', op: 'group.set_locked', cat: 'admin', confirm: true, http: ['PUT', '/groups/{group}/locked'], hint: ACT, desc: pb('Trava/destrava a edição das informações do grupo só para admins.', 'Locks/unlocks group info editing to admins only.'), shape: { group: GROUP, value: BOOL('true só admins editam', 'true admins-only edit') } });
add({ name: 'whatsapp_group_set_announce', op: 'group.set_announce', cat: 'admin', confirm: true, http: ['PUT', '/groups/{group}/announce'], hint: ACT, desc: pb('Só admins enviam mensagens no grupo (true) ou todos (false).', 'Only admins can send in the group (true) or everyone (false).'), shape: { group: GROUP, value: BOOL('true só admins enviam', 'true admins-only send') } });
add({
    name: 'whatsapp_group_invite_link', op: 'group.invite_link', cat: 'read', http: ['GET', '/groups/{group}/invite-link'], hint: READ, confirmWhen: (a) => a.reset === true,
    desc: pb('Mostra o link de convite do grupo. reset=true invalida o link antigo e exige confirm=true.', 'Shows the group invite link. reset=true revokes the old link and requires confirm=true.'),
    shape: { group: GROUP, reset: z.boolean().optional().describe(pb('true gera link novo (invalida o atual)', 'true makes a new link (revokes current)')), confirm: z.boolean().optional().describe(pb('Obrigatório só com reset=true', 'Required only with reset=true')) },
});
add({ name: 'whatsapp_group_join', op: 'group.join', cat: 'admin', confirm: true, http: ['POST', '/groups/join'], hint: ACT, desc: pb('Entra num grupo por link de convite (limite diário).', 'Joins a group via invite link (daily limit).'), shape: { link: str(5, 512).describe(pb('Link de convite do grupo', 'Group invite link')) } });
add({ name: 'whatsapp_group_preview', op: 'group.preview', cat: 'read', http: ['GET', '/groups/preview'], hint: READ, desc: pb('Vê nome, descrição e tamanho de um grupo pelo link, sem entrar.', 'Previews name, topic and size of a group from its link, without joining.'), shape: { link: str(5, 512).describe(pb('Link de convite do grupo', 'Group invite link')) } });
add({ name: 'whatsapp_group_leave', op: 'group.leave', cat: 'admin', confirm: true, http: ['POST', '/groups/{group}/leave'], hint: DESTR, desc: pb('Sai de um grupo.', 'Leaves a group.'), shape: { group: GROUP } });
add({ name: 'whatsapp_group_requests', op: 'group.requests', cat: 'read', http: ['GET', '/groups/{group}/requests'], hint: READ, desc: pb('Lista pedidos pendentes para entrar no grupo.', 'Lists pending requests to join the group.'), shape: { group: GROUP } });
add({ name: 'whatsapp_group_approve', op: 'group.approve', cat: 'admin', confirm: true, http: ['POST', '/groups/{group}/requests/approve'], hint: ACT, desc: pb('Aprova pedidos de entrada no grupo.', 'Approves requests to join the group.'), shape: { group: GROUP, participants: PARTICIPANTS() } });
add({ name: 'whatsapp_group_reject', op: 'group.reject', cat: 'admin', confirm: true, http: ['POST', '/groups/{group}/requests/reject'], hint: DESTR, desc: pb('Recusa pedidos de entrada no grupo.', 'Rejects requests to join the group.'), shape: { group: GROUP, participants: PARTICIPANTS() } });
// ——— 3.7 canais ———
add({ name: 'whatsapp_channel_list', op: 'channel.list', cat: 'read', http: ['GET', '/channels'], hint: READ, desc: pb('Lista os canais que o número segue.', 'Lists the channels the number follows.'), shape: {} });
add({
    name: 'whatsapp_channel_info', op: 'channel.info', cat: 'read', http: ['GET', '/channels/info'], hint: READ, needOne: ['newsletter_id', 'invite'],
    desc: pb('Dados de um canal, por newsletter_id ou convite (um dos dois).', 'Channel data, by newsletter_id or invite (one of them).'),
    shape: { newsletter_id: str(3, 128).optional(), invite: str(3, 512).optional() },
});
add({ name: 'whatsapp_channel_follow', op: 'channel.follow', cat: 'act', confirm: true, http: ['POST', '/channels/follow'], hint: ACT, desc: pb('Passa a seguir um canal.', 'Follows a channel.'), shape: { newsletter_id: str(3, 128) } });
add({ name: 'whatsapp_channel_unfollow', op: 'channel.unfollow', cat: 'act', confirm: true, http: ['POST', '/channels/unfollow'], hint: DESTR, desc: pb('Deixa de seguir um canal.', 'Unfollows a channel.'), shape: { newsletter_id: str(3, 128) } });
add({ name: 'whatsapp_channel_messages', op: 'channel.messages', cat: 'read', http: ['GET', '/channels/messages'], hint: READ, desc: pb('Lê as últimas mensagens de um canal.', 'Reads the latest messages of a channel.'), shape: { newsletter_id: str(3, 128), count: INT(1, 100).optional() } });
// ——— v1.4 (14/11/2026): PIX, evento, bloqueio, conversas, perfil, comunidades, canais, grupos, presença ———
const COMMUNITY = str(3, 128).describe(pb('ID da comunidade (…@g.us)', 'Community id (…@g.us)'));
add({
    name: 'whatsapp_send_pix', op: 'send.pix', cat: 'send', confirm: true, http: ['POST', '/messages/pix'], hint: SEND,
    desc: pb('Envia uma cobrança PIX: mensagem com o código "copia e cola" (montado a partir da chave) e o botão "Copiar código PIX". Não confere o pagamento.', 'Sends a PIX charge: message with the copy-and-paste code (built from the key) and a "copy code" button. Does not verify payment.'),
    shape: {
        to: PHONE, body: str(1, 700).describe(pb('Texto da mensagem', 'Message text')), footer: str(0, 60).optional(),
        merchant_name: str(1, 25).describe(pb('Nome do recebedor (até 25)', 'Receiver name (max 25)')), key: str(1, 140).describe(pb('Chave PIX', 'PIX key')),
        key_type: z.enum(['EVP', 'CPF', 'CNPJ', 'PHONE', 'EMAIL']).describe(pb('Tipo da chave', 'Key type')), city: str(0, 15).optional().describe(pb('Cidade do recebedor (padrão SAO PAULO)', 'Receiver city')),
        amount: z.number().min(0).max(1000000).optional().describe(pb('Valor em reais; vazio deixa quem paga digitar', 'Amount in BRL; empty lets the payer type it')),
        reference_id: str(1, 25).regex(/^[A-Za-z0-9]+$/).optional().describe(pb('Código do pedido (letras e números)', 'Order code (letters and digits)')),
        include_code: z.boolean().optional().describe(pb('Padrão: sim. O botão "Copiar código PIX" vai sempre', 'Default: yes. The "Copy PIX code" button is always sent')),
    },
});
add({
    name: 'whatsapp_send_event', op: 'send.event', cat: 'send', confirm: true, http: ['POST', '/messages/event'], hint: SEND,
    desc: pb('Envia um convite de evento (nome, início no futuro e, se quiser, fim, local e link).', 'Sends an event invite (name, future start and optionally end, place and link).'),
    shape: {
        ...sendBase, name: str(1, 100).describe(pb('Nome do evento', 'Event name')), description: str(0, 2048).optional(),
        start_time: str(10, 40).describe(pb('Início, ISO 8601 no futuro', 'Start, future ISO 8601')), end_time: str(10, 40).optional(),
        join_link: HTTPS_URL.optional(), location_name: str(0, 100).optional(),
        latitude: z.number().min(-90).max(90).optional().describe(pb('Latitude do local (de -90 a 90)', 'Place latitude (-90 to 90)')), longitude: z.number().min(-180).max(180).optional().describe(pb('Longitude do local (de -180 a 180)', 'Place longitude (-180 to 180)')),
        extra_guests_allowed: z.boolean().optional().describe(pb('true deixa quem confirma levar mais gente', 'true lets guests bring more people')),
    },
});
add({ name: 'whatsapp_contact_block', op: 'contact.block', cat: 'admin', confirm: true, http: ['POST', '/contacts/{phone}/block'], hint: DESTR, desc: pb('Bloqueia um contato no WhatsApp do número.', 'Blocks a contact on the number.'), shape: { phone: PHONE } });
add({ name: 'whatsapp_contact_unblock', op: 'contact.unblock', cat: 'admin', confirm: true, http: ['POST', '/contacts/{phone}/unblock'], hint: ACT, desc: pb('Desbloqueia um contato.', 'Unblocks a contact.'), shape: { phone: PHONE } });
add({ name: 'whatsapp_contact_blocklist', op: 'contact.blocklist', cat: 'read', http: ['GET', '/blocked-contacts'], hint: READ, desc: pb('Lista os contatos bloqueados.', 'Lists blocked contacts.'), shape: {} });
add({ name: 'whatsapp_chat_mute', op: 'chat.mute', cat: 'act', confirm: true, http: ['POST', '/chats/{chat}/mute'], hint: ACT, desc: pb('Silencia (value=true) ou volta a avisar (false) uma conversa.', 'Mutes (value=true) or unmutes a chat.'), shape: { chat: CHAT, value: BOOL('true silencia', 'true mutes'), seconds: INT(0, 31536000).optional().describe(pb('Por quantos segundos; vazio = sempre', 'For how many seconds; empty = forever')) } });
add({ name: 'whatsapp_chat_mark_unread', op: 'chat.mark_unread', cat: 'act', confirm: true, http: ['POST', '/chats/{chat}/unread'], hint: ACT, desc: pb('Marca a conversa como não lida (true) ou lida (false).', 'Marks the chat unread (true) or read (false).'), shape: { chat: CHAT, unread: BOOL('true = não lida', 'true = unread') } });
add({ name: 'whatsapp_chat_delete', op: 'chat.delete', cat: 'admin', confirm: true, http: ['DELETE', '/chats/{chat}'], hint: DESTR, desc: pb('Apaga a conversa do aparelho do número (não apaga para a outra pessoa; não tem volta).', 'Deletes the chat from the number\'s device (not for the other side; cannot be undone).'), shape: { chat: CHAT, delete_media: z.boolean().optional().describe(pb('true apaga também as fotos, vídeos e arquivos da conversa', 'true also deletes the chat photos, videos and files')) } });
add({ name: 'whatsapp_message_pin', op: 'message.pin', cat: 'act', confirm: true, http: ['POST', '/messages/{message_id}/pin'], hint: ACT, desc: pb('Fixa (value=true) ou solta (false) uma mensagem na conversa.', 'Pins (value=true) or unpins a message in the chat.'), shape: { chat: CHAT, message_id: MSG_ID, value: BOOL('true fixa', 'true pins'), from_me: z.boolean().optional().describe(pb('A mensagem foi enviada por este número?', 'Was the message sent by this number?')), sender: PHONE.optional().describe(pb('Em grupo, quem enviou a mensagem (telefone com DDI)', 'In a group, who sent the message (phone with country code)')), seconds: z.union([z.literal(86400), z.literal(604800), z.literal(2592000)]).optional().describe(pb('Duração: 86400, 604800 (padrão) ou 2592000', 'Duration: 86400, 604800 (default) or 2592000')) } });
add({ name: 'whatsapp_profile_about', op: 'profile.about', cat: 'act', confirm: true, http: ['PUT', '/profile/about'], hint: ACT, desc: pb('Muda o recado do perfil (1 a 139 caracteres).', 'Changes the profile about text (1 to 139 chars).'), shape: { text: str(1, 139) } });
add({ name: 'whatsapp_privacy_set', op: 'privacy.set', cat: 'act', confirm: true, http: ['PUT', '/profile/privacy'], hint: ACT, desc: pb('Muda uma regra de privacidade do número.', 'Changes one privacy rule of the number.'), shape: { name: z.enum(['groupadd', 'last', 'status', 'profile', 'readreceipts', 'online', 'calladd', 'messages']), value: z.enum(['all', 'contacts', 'contact_blacklist', 'none', 'match_last_seen', 'known']) } });
add({ name: 'whatsapp_community_create', op: 'community.create', cat: 'admin', confirm: true, http: ['POST', '/communities'], hint: ACT, desc: pb('Cria uma comunidade (o grupo de avisos nasce junto).', 'Creates a community (the announcement group is created too).'), shape: { name: str(1, 25), description: str(0, 500).optional() } });
add({ name: 'whatsapp_community_groups', op: 'community.groups', cat: 'read', http: ['GET', '/communities/{community}/groups'], hint: READ, desc: pb('Lista os grupos de uma comunidade.', 'Lists the groups of a community.'), shape: { community: COMMUNITY } });
add({ name: 'whatsapp_community_link', op: 'community.link', cat: 'admin', confirm: true, http: ['POST', '/communities/{community}/groups/link'], hint: ACT, desc: pb('Coloca um grupo que o número administra dentro da comunidade.', 'Adds a group the number administers to the community.'), shape: { community: COMMUNITY, group: GROUP } });
add({ name: 'whatsapp_community_unlink', op: 'community.unlink', cat: 'admin', confirm: true, http: ['POST', '/communities/{community}/groups/unlink'], hint: DESTR, desc: pb('Tira um grupo da comunidade (o grupo continua existindo).', 'Removes a group from the community (the group stays).'), shape: { community: COMMUNITY, group: GROUP } });
add({ name: 'whatsapp_channel_create', op: 'channel.create', cat: 'admin', confirm: true, http: ['POST', '/channels'], hint: ACT, desc: pb('Cria um canal.', 'Creates a channel.'), shape: { name: str(1, 100), description: str(0, 500).optional() } });
add({ name: 'whatsapp_channel_mute', op: 'channel.mute', cat: 'act', confirm: true, http: ['POST', '/channels/mute'], hint: ACT, desc: pb('Silencia (true) ou volta a avisar (false) um canal seguido.', 'Mutes (true) or unmutes a followed channel.'), shape: { newsletter_id: str(3, 120), value: BOOL('true silencia', 'true mutes') } });
add({ name: 'whatsapp_group_member_add_mode', op: 'group.member_add_mode', cat: 'admin', confirm: true, http: ['PUT', '/groups/{group}/member-add-mode'], hint: ACT, desc: pb('Define quem adiciona membros: só admins (admin_add) ou todos (all_member_add).', 'Sets who can add members: admins only or everyone.'), shape: { group: GROUP, mode: z.enum(['admin_add', 'all_member_add']) } });
add({ name: 'whatsapp_group_join_approval', op: 'group.join_approval', cat: 'admin', confirm: true, http: ['PUT', '/groups/{group}/join-approval'], hint: ACT, desc: pb('Liga ou desliga a aprovação de quem pede para entrar no grupo.', 'Turns join approval on or off for the group.'), shape: { group: GROUP, value: BOOL('true liga', 'true turns on') } });
add({ name: 'whatsapp_group_member_label', op: 'group.member_label', cat: 'act', confirm: true, http: ['POST', '/groups/{group}/member-label'], hint: ACT, desc: pb('Muda a etiqueta do próprio número dentro do grupo (vazio remove).', 'Changes the number\'s own member label in the group (empty removes).'), shape: { group: GROUP, label: str(0, 30).optional() } });
add({ name: 'whatsapp_presence_subscribe', op: 'presence.subscribe', cat: 'act', confirm: true, http: ['POST', '/presence/subscribe'], hint: ACT, desc: pb('Passa a acompanhar se um contato está online; os avisos chegam como presence.update, só se a pessoa não escondeu o "online".', 'Starts tracking a contact\'s online state; notices arrive as presence.update, only if the person did not hide "online".'), shape: { to: PHONE } });
add({ name: 'whatsapp_story_delete', op: 'story.delete', cat: 'act', confirm: true, http: ['DELETE', '/status/{id}'], hint: DESTR, desc: pb('Apaga um status publicado por este número.', 'Deletes a status published by this number.'), shape: { id: MSG_ID } });
// ——— 4.3 agendamentos (uma mensagem por vez) ———
add({ name: 'whatsapp_schedule_list', op: 'schedule.list', cat: 'read', http: ['GET', '/schedules'], hint: READ, desc: pb('Lista as mensagens agendadas (por padrão as pendentes; filtre por situação).', 'Lists scheduled messages (pending by default; filter by status).'), shape: { status: z.enum(['pending', 'sent', 'failed', 'canceled']).optional().describe(pb('Filtra pela situação', 'Filter by status')), limit: INT(1, 100).optional() } });
add({ name: 'whatsapp_schedule_get', op: 'schedule.get', cat: 'read', http: ['GET', '/schedules/{id}'], hint: READ, desc: pb('Mostra um agendamento.', 'Shows a scheduled message.'), shape: { id: str(1, 128).describe('schedule_id') } });
add({ name: 'whatsapp_schedule_cancel', op: 'schedule.cancel', cat: 'act', confirm: true, http: ['DELETE', '/schedules/{id}'], hint: DESTR, desc: pb('Cancela uma mensagem agendada.', 'Cancels a scheduled message.'), shape: { id: str(1, 128).describe('schedule_id') } });
// ——— v1.2 (adendo §9) ———
add({ name: 'whatsapp_instance_info', op: 'instance.info', cat: 'read', http: ['GET', '/instance/info'], hint: READ, desc: pb('Versão, limites de tamanho e recursos disponíveis do número.', 'Version, size limits and available features of the number.'), shape: {} });
const BTN_TYPE = z.enum(['reply', 'url', 'copy', 'call', 'location']);
const BUTTON = z.object({
    type: BTN_TYPE.describe('reply | url | copy | call | location'),
    id: str(1, 100).optional().describe(pb('reply: id devolvido quando clicam', 'reply: id returned on click')),
    text: str(1, 25).optional().describe(pb('Texto do botão (até 25)', 'Button text (max 25)')),
    url: HTTPS_URL.optional().describe('url: https'),
    code: str(1, 64).optional().describe(pb('copy: texto copiado', 'copy: copied text')),
    phone: str(5, 40).optional().describe(pb('call: telefone', 'call: phone')),
});
add({
    name: 'whatsapp_send_interactive', op: 'send.interactive', cat: 'send', confirm: true, http: ['POST', '/messages/interactive'], hint: SEND,
    desc: pb('Envia texto com botões: resposta (reply), link (url), copiar (copy) e ligar (call) — provados em aparelho real em 12/11/2026. O botão location ainda não foi provado. LISTA e CARROSSEL NÃO funcionam (o WhatsApp mostra "mensagem incompatível"; a API recusa com interactive_unsupported). O WhatsApp pode aceitar e não mostrar os botões.', 'Sends text with buttons: reply, link (url), copy and call — proven on a real device on 11/12/2026. The location button is not proven yet. LIST and CAROUSEL do NOT work (WhatsApp shows "incompatible message"; the API refuses with interactive_unsupported). WhatsApp may accept but not show the buttons.'),
    shape: { to: TO, body: str(1, 1024).describe(pb('Texto da mensagem (até 1024)', 'Message text (max 1024)')), footer: str(0, 60).optional(), buttons: z.array(BUTTON).min(1).max(10).describe(pb('1 a 10 botões; location vai sozinho', '1 to 10 buttons; location goes alone')), reply_to: REPLY, schedule_at: SCHEDULE },
});
const statusShape = { allow_reshare: z.boolean().optional().describe(pb('Permitir que compartilhem', 'Allow resharing')) };
add({
    name: 'whatsapp_status_text', op: 'status.text', cat: 'status', confirm: true, warn: STATUS_WARN, http: ['POST', '/status/text'], hint: SEND,
    desc: pb('Publica um STATUS de texto (até 700) para todos os contatos. Limite padrão 3 por dia; não agenda.', 'Posts a text STATUS (max 700) to all contacts. Default limit 3 per day; cannot be scheduled.'),
    shape: { text: str(1, 700).describe(pb('Texto do status', 'Status text')), ...statusShape },
});
add({
    name: 'whatsapp_status_image', op: 'status.image', cat: 'status', confirm: true, warn: STATUS_WARN, http: ['POST', '/status/image'], hint: SEND, media: mediaKind('image', { required: true }),
    desc: pb('Publica um STATUS de imagem (até 10 MB) para todos os contatos. Limite padrão 3 por dia.', 'Posts an image STATUS (up to 10 MB) to all contacts. Default limit 3 per day.'),
    shape: { ...mediaShape('da imagem'), caption: CAPTION, ...statusShape },
});
add({
    name: 'whatsapp_status_video', op: 'status.video', cat: 'status', confirm: true, warn: STATUS_WARN, http: ['POST', '/status/video'], hint: SEND, media: mediaKind('video', { required: true }),
    desc: pb('Publica um STATUS de vídeo (até 16 MB) para todos os contatos. Limite padrão 3 por dia.', 'Posts a video STATUS (up to 16 MB) to all contacts. Default limit 3 per day.'),
    shape: { ...mediaShape('do vídeo'), caption: CAPTION, ...statusShape },
});
add({
    name: 'whatsapp_events_list', op: 'events.list', cat: 'read', http: ['GET', '/events'], hint: READ,
    desc: pb('Consulta avisos novos (mensagens recebidas etc.) quando delivery_mode é pull ou both. wait (1 a 25 s) espera um aviso chegar. Guarde next_after para a próxima consulta.', 'Polls new events (received messages etc.) when delivery_mode is pull or both. wait (1 to 25 s) waits for an event. Keep next_after for the next call.'),
    shape: { after: INT(0, Number.MAX_SAFE_INTEGER).optional().describe(pb('Só avisos com id maior que este', 'Only events with id greater than this')), limit: INT(1, 100).optional(), wait: INT(1, 25).optional().describe(pb('Espera até N segundos por um aviso (máx. 3 esperas ao mesmo tempo)', 'Waits up to N seconds for an event (max 3 concurrent waits)')) },
});
add({
    name: 'whatsapp_events_ack', op: 'events.ack', cat: 'act', http: ['POST', '/events/ack'], hint: ACT,
    desc: pb('Confirma que os avisos até o id informado já foram processados.', 'Acknowledges that events up to the given id were processed.'),
    shape: { up_to: INT(1, Number.MAX_SAFE_INTEGER).describe(pb('Maior id já processado', 'Highest processed id')) },
});
add({
    name: 'whatsapp_activity_list', op: 'activity.list', cat: 'read', http: ['GET', '/activity'], hint: READ,
    desc: pb('Últimas operações feitas pela API (sem o texto das mensagens), com filtros.', 'Latest operations done through the API (no message text), with filters.'),
    shape: { limit: INT(1, 200).optional(), op: str(0, 40).optional().describe(pb('Filtra por operação (ex. send.text)', 'Filter by operation')), status: str(0, 6).optional().describe(pb('Filtra por situação (ex. ok, erro)', 'Filter by status')), before: INT(1, Number.MAX_SAFE_INTEGER).optional().describe(pb('Registros anteriores a este id', 'Records before this id')) },
});
add({
    name: 'whatsapp_metrics_get', op: 'metrics.get', cat: 'read', http: ['GET', '/metrics'], hint: READ,
    desc: pb('Métricas dos últimos N dias: enviadas/falhas por dia, por operação e erro, tempo médio, entregues e avisos.', 'Metrics for the last N days: sent/failed per day, by operation and error, average time, delivered and webhooks.'),
    shape: { days: INT(1, 30).optional().describe(pb('Dias (1 a 30; padrão 14)', 'Days (1 to 30; default 14)')) },
});
add({ name: 'whatsapp_label_list', op: 'label.list', cat: 'read', http: ['GET', '/labels'], hint: READ, desc: pb('Lista as etiquetas próprias da instância (não aparecem no app do WhatsApp).', 'Lists the instance own labels (not shown in the WhatsApp app).'), shape: {} });
add({ name: 'whatsapp_label_create', op: 'label.create', cat: 'act', http: ['POST', '/labels'], hint: ACT, desc: pb('Cria uma etiqueta (até 50 por instância).', 'Creates a label (max 50 per instance).'), shape: { name: str(1, 40), color: z.enum(['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink', 'brown', 'black']).optional() } });
add({ name: 'whatsapp_label_delete', op: 'label.delete', cat: 'act', confirm: true, http: ['DELETE', '/labels/{id}'], hint: DESTR, desc: pb('Apaga uma etiqueta e tira dela todas as conversas.', 'Deletes a label and unassigns all chats.'), shape: { id: INT(1, Number.MAX_SAFE_INTEGER).describe(pb('Id da etiqueta', 'Label id')) } });
add({ name: 'whatsapp_label_assign', op: 'label.assign', cat: 'act', http: ['POST', '/labels/{id}/chats'], hint: ACT, desc: pb('Põe uma etiqueta numa conversa.', 'Assigns a label to a chat.'), shape: { id: INT(1, Number.MAX_SAFE_INTEGER).describe(pb('Id da etiqueta', 'Label id')), chat: CHAT } });
add({ name: 'whatsapp_label_unassign', op: 'label.unassign', cat: 'act', http: ['DELETE', '/labels/{id}/chats'], hint: ACT, desc: pb('Tira uma etiqueta de uma conversa.', 'Removes a label from a chat.'), shape: { id: INT(1, Number.MAX_SAFE_INTEGER).describe(pb('Id da etiqueta', 'Label id')), chat: CHAT } });
add({ name: 'whatsapp_label_chats', op: 'label.chats', cat: 'read', http: ['GET', '/labels/{id}/chats'], hint: READ, desc: pb('Lista as conversas que têm uma etiqueta.', 'Lists the chats that have a label.'), shape: { id: INT(1, Number.MAX_SAFE_INTEGER).describe(pb('Id da etiqueta', 'Label id')), limit: INT(1, 1000).optional(), offset: INT(0, 100000).optional(), search: str(0, 100).optional().describe(pb('Texto a procurar', 'Text to search')), archived: z.boolean().optional().describe(pb('true para as arquivadas', 'true for archived')) } });
// aprovações: o assistente só LÊ. Aprovar e recusar NÃO existem aqui (o servidor também nega ao cliente "mcp").
add({ name: 'whatsapp_approvals_list', op: 'approvals.list', cat: 'read', http: ['GET', '/approvals'], hint: READ, desc: pb('Lista envios que esperam a aprovação do dono (sem o texto). Quem aprova é o dono, no painel.', 'Lists sends waiting for the owner approval (no text). The owner approves in the panel.'), shape: { status: str(0, 20).optional().describe('pending | approved | rejected | expired'), limit: INT(1, 100).optional() } });
add({ name: 'whatsapp_approvals_get', op: 'approvals.get', cat: 'read', http: ['GET', '/approvals/{id}'], hint: READ, desc: pb('Mostra um pedido de aprovação (situação e prazo).', 'Shows an approval request (status and deadline).'), shape: { id: str(1, 64).describe('approval_id') } });
// integrações (nunca ecoam segredos)
const SECRET_NOTE = pb('O segredo passa pela conversa; prefira configurar no painel. Nunca é repetido nas respostas.', 'The secret passes through the chat; prefer the panel. It is never repeated in outputs.');
add({
    name: 'whatsapp_integrations_get', op: 'integrations.get', cat: 'read', http: ['GET', '/integrations/{type}'], hint: READ,
    desc: pb('Mostra as integrações (Chatwoot, S3, bot). Sem type lista todas. Segredos nunca voltam.', 'Shows integrations (Chatwoot, S3, bot). Without type lists all. Secrets never come back.'),
    shape: { type: z.enum(['chatwoot', 's3', 'bot']).optional() },
});
const chatwootShape = {
    url: HTTPS_URL.optional().describe(pb('Chatwoot: endereço https da instalação', 'Chatwoot: https address of the installation')),
    account_id: INT(1, 1e9).optional(), inbox_id: INT(1, 1e9).optional().describe(pb('Caixa de entrada do tipo API', 'API-type inbox')),
    api_token: str(1, 200).optional().describe(pb('Token do Chatwoot. ', 'Chatwoot token. ') + SECRET_NOTE),
    ignore_groups: z.boolean().optional(), sign_messages: z.boolean().optional(), reopen_conversation: z.boolean().optional(), name_prefix: str(0, 30).optional(), enabled: z.boolean().optional(),
};
const s3Shape = {
    endpoint: HTTPS_URL.optional().describe(pb('Endereço https do S3/R2/Backblaze/MinIO', 'https endpoint')), region: str(0, 40).optional(), bucket: str(1, 100).optional(),
    access_key: str(1, 200).optional().describe(pb('Chave de acesso. ', 'Access key. ') + SECRET_NOTE), secret_key: str(1, 200).optional().describe(pb('Chave secreta. ', 'Secret key. ') + SECRET_NOTE),
    path_style: z.boolean().optional(), prefix: str(0, 100).optional(), url_mode: z.enum(['presigned', 'public']).optional(), public_base_url: HTTPS_URL.optional(), expire_days: INT(0, 3650).optional(), enabled: z.boolean().optional(),
};
const botShape = {
    type: z.enum(['typebot', 'dify', 'flowise', 'openai', 'anthropic', 'n8n', 'webhook']).describe(pb('Tipo do bot', 'Bot type')),
    url: HTTPS_URL.optional(), bot_id: str(0, 200).optional(),
    api_key: str(1, 300).optional().describe(pb('Chave do serviço do bot. ', 'Bot service key. ') + SECRET_NOTE),
    api_key_header: str(0, 60).optional(),
    signing_secret: str(1, 300).optional().describe(pb('n8n/webhook: defina o seu próprio segredo de assinatura; se omitir, a API gera um que só aparece uma vez e este assistente não mostra. ', 'n8n/webhook: set your own signing secret; if omitted the API generates one shown only once, which this assistant does not display. ') + SECRET_NOTE),
    model: str(0, 100).optional(), system_prompt: str(0, 8000).optional(), max_tokens: INT(1, 100000).optional(), history_messages: INT(0, 20).optional(), send_history: z.boolean().optional(),
    trigger: z.enum(['all', 'keyword', 'first_message']).optional(), keywords: z.array(str(1, 60)).max(50).optional(), finish_keywords: z.array(str(1, 60)).max(50).optional(),
    ignore_groups: z.boolean().optional(), ignore_jids: z.array(str(3, 128)).max(100).optional(), expire_minutes: INT(1, 100000).optional(), delay_seconds: INT(0, 10).optional(), unknown_message: str(0, 500).optional(),
    stop_on_human_minutes: INT(0, 100000).optional(), debounce: z.boolean().optional(), enabled: z.boolean().optional().describe(pb('Nasce desligado; true liga o bot (ele passa a responder clientes sozinho)', 'Born off; true turns the bot on (it will answer customers by itself)')),
};
const INTEG_WARN = 'ATENÇÃO: altera ligações com sistemas de terceiros desta instância (envia dados a eles) e, quando o bot responde, envia mensagem real; só com confirm=true depois do usuário aprovar.';
add({ name: 'whatsapp_integrations_chatwoot_set', op: 'integrations.chatwoot.set', cat: 'act', confirm: true, warn: INTEG_WARN, scrub: true, http: ['PUT', '/integrations/chatwoot'], hint: ACT, desc: pb('Grava a integração com o Chatwoot (atualização parcial; testa a conexão antes de gravar).', 'Saves the Chatwoot integration (partial update; tests the connection before saving).'), shape: chatwootShape });
add({ name: 'whatsapp_integrations_chatwoot_test', op: 'integrations.chatwoot.test', cat: 'act', confirm: true, warn: INTEG_WARN, scrub: true, noEmptyBody: true, http: ['POST', '/integrations/chatwoot/test'], hint: ACT, desc: pb('Testa a conexão com o Chatwoot (sem campos testa o gravado; com campos testa sem gravar). 1 teste a cada 3 s.', 'Tests the Chatwoot connection (without fields tests the saved one; with fields tests without saving). 1 test per 3 s.'), shape: chatwootShape });
add({ name: 'whatsapp_integrations_s3_set', op: 'integrations.s3.set', cat: 'act', confirm: true, warn: INTEG_WARN, scrub: true, http: ['PUT', '/integrations/s3'], hint: ACT, desc: pb('Grava o armazenamento S3 onde a mídia recebida será guardada (testa antes de gravar).', 'Saves the S3 storage for received media (tests before saving).'), shape: s3Shape });
add({ name: 'whatsapp_integrations_s3_test', op: 'integrations.s3.test', cat: 'act', confirm: true, warn: INTEG_WARN, scrub: true, noEmptyBody: true, http: ['POST', '/integrations/s3/test'], hint: ACT, desc: pb('Testa a conexão com o S3 (sem campos testa o gravado). 1 teste a cada 3 s.', 'Tests the S3 connection (without fields tests the saved one). 1 test per 3 s.'), shape: s3Shape });
add({ name: 'whatsapp_integrations_bot_set', op: 'integrations.bot.set', cat: 'act', confirm: true, warn: INTEG_WARN, scrub: true, http: ['PUT', '/integrations/bot'], hint: ACT, desc: pb('Cria ou muda o bot que responde os clientes (nasce desligado; enabled=true liga). Os envios do bot seguem ritmo, trava e "não perturbe".', 'Creates or changes the bot that answers customers (born off; enabled=true turns it on). Bot sends follow rate limits, lock and do-not-disturb.'), shape: botShape });
add({ name: 'whatsapp_integrations_bot_test', op: 'integrations.bot.test', cat: 'act', confirm: true, warn: INTEG_WARN, scrub: true, http: ['POST', '/integrations/bot/test'], hint: ACT, desc: pb('Chama o bot com um texto e mostra a resposta; nada vai ao WhatsApp. 10 por minuto.', 'Calls the bot with a text and shows the reply; nothing goes to WhatsApp. 10 per minute.'), shape: { text: str(1, 2000).describe(pb('Texto de teste', 'Test text')) } });
add({ name: 'whatsapp_integrations_bot_sessions', op: 'integrations.bot.sessions', cat: 'read', scrub: true, http: ['GET', '/integrations/bot/sessions'], hint: READ, desc: pb('Sessões ativas do bot e estatísticas das últimas 24 h.', 'Active bot sessions and last-24h stats.'), shape: {} });
add({ name: 'whatsapp_integrations_bot_reset', op: 'integrations.bot.reset', cat: 'act', confirm: true, warn: INTEG_WARN, scrub: true, http: ['POST', '/integrations/bot/sessions/{chat}/reset'], hint: DESTR, desc: pb('Apaga a memória e a sessão do bot numa conversa.', 'Erases the bot memory and session for a chat.'), shape: { chat: CHAT } });
add({ name: 'whatsapp_integrations_bot_pause', op: 'integrations.bot.pause', cat: 'act', confirm: true, warn: INTEG_WARN, scrub: true, http: ['POST', '/integrations/bot/sessions/{chat}/pause'], hint: ACT, desc: pb('Pausa o bot numa conversa por N minutos (0 volta a responder).', 'Pauses the bot in a chat for N minutes (0 resumes).'), shape: { chat: CHAT, minutes: INT(0, 525600).describe(pb('Minutos de pausa; 0 volta', 'Pause minutes; 0 resumes')) } });
add({ name: 'whatsapp_integrations_delete', op: 'integrations.delete', cat: 'admin', confirm: true, warn: INTEG_WARN, scrub: true, http: ['DELETE', '/integrations/{type}'], hint: DESTR, desc: pb('Apaga uma integração desta instância (Chatwoot, S3 ou bot). Apagar o bot também apaga as sessões dele. Não tem volta.', 'Deletes an integration of this instance (Chatwoot, S3 or bot). Deleting the bot also deletes its sessions. Cannot be undone.'), shape: { type: z.enum(['chatwoot', 's3', 'bot']).describe(pb('Qual integração apagar', 'Which integration to delete')) } });
add({ name: 'whatsapp_integrations_chatwoot_rotate_token', op: 'integrations.chatwoot.rotate_token', cat: 'act', confirm: true, warn: INTEG_WARN, scrub: true, noEmptyBody: true, http: ['POST', '/integrations/chatwoot/rotate-token'], hint: ACT, desc: pb('Gira o token do webhook do Chatwoot: o antigo deixa de valer na hora e o Chatwoot precisa receber o novo. O token novo não é mostrado aqui (segredo): copie no painel.', 'Rotates the Chatwoot webhook token: the old one stops working at once and Chatwoot must receive the new one. The new token is not shown here (secret): copy it from the panel.'), shape: {} });
add({ name: 'whatsapp_sandbox_simulate_receive', op: 'sandbox.simulate_receive', cat: 'act', http: ['POST', '/sandbox/simulate/receive'], hint: ACT, desc: pb('SÓ em instância de teste (sandbox): simula uma mensagem recebida; nada sai para o WhatsApp. 30 por hora.', 'ONLY on a sandbox instance: simulates a received message; nothing leaves to WhatsApp. 30 per hour.'), shape: { from: PHONE, text: str(1, 4096) } });

// ——— 8.4 mensagem temporária por envio ———
const EXPIRES = z.union([z.literal(86400), z.literal(604800), z.literal(7776000)]).optional()
    .describe(pb('Mensagem temporária: some depois de 86400 (24 h), 604800 (7 dias) ou 7776000 (90 dias) segundos', 'Disappearing message: vanishes after 86400 (24 h), 604800 (7 days) or 7776000 (90 days) seconds'));
const APPROVAL = z.boolean().optional().describe(pb('true: a mensagem espera a aprovação do dono no painel (nada sai antes). Só aceita mídia por media_url', 'true: the message waits for the owner approval in the panel (nothing leaves before). Media via media_url only'));
for (const d of D) {
    if (d.op.startsWith('send.'))
        d.shape = { ...d.shape, expires_in: EXPIRES };
    if (d.op.startsWith('send.') || d.op.startsWith('status.'))
        d.shape = { ...d.shape, approval: APPROVAL };
}
export const WHATSAPP_DEFS = D;
// ——— segurança de arquivos locais ———
const isInside = (root, target) => {
    const rel = path.relative(root, target);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
async function allowedRoots(cwd, home) {
    const roots = [];
    for (const r of [cwd, home]) {
        if (!r || r === path.parse(r).root)
            continue; // nunca a raiz do disco
        try {
            roots.push({ lexical: path.resolve(r), real: await realpath(r) });
        }
        catch {
            /* pasta inexistente: ignora */
        }
    }
    return roots;
}
/**
 * Confere um caminho que o usuário informou. Recusa: fora da pasta atual/home (pelo
 * caminho escrito E pelo real, então link simbólico para fora não passa), arquivos ou
 * pastas ocultos (.ssh, .env…) e o que não for arquivo comum.
 */
export async function checkLocalPath(input, { mustExist = true, cwd = process.cwd(), home = os.homedir() } = {}) {
    if (typeof input !== 'string' || input.includes('\0') || input.trim() === '')
        throw new WaLocalError('Caminho de arquivo inválido.');
    const expanded = input.startsWith('~/') ? path.join(home, input.slice(2)) : input;
    const abs = path.resolve(cwd, expanded);
    const roots = await allowedRoots(cwd, home);
    if (!roots.some((r) => isInside(r.lexical, abs) || isInside(r.real, abs))) {
        throw new WaLocalError('Recusei o caminho: só leio ou gravo arquivos dentro da pasta atual ou da sua pasta pessoal.');
    }
    let real;
    if (mustExist) {
        try {
            real = await realpath(abs);
        }
        catch {
            throw new WaLocalError('Arquivo não encontrado: ' + path.basename(abs));
        }
    }
    else {
        // gravação: confere a pasta; o arquivo em si será criado sem seguir link (O_EXCL)
        try {
            real = path.join(await realpath(path.dirname(abs)), path.basename(abs));
        }
        catch {
            throw new WaLocalError('A pasta de destino não existe.');
        }
    }
    const root = roots.find((r) => isInside(r.real, real));
    if (!root)
        throw new WaLocalError('Recusei o caminho: ele aponta (ou o link simbólico aponta) para fora da pasta atual e da sua pasta pessoal.');
    const rel = path.relative(root.real, real);
    if (rel.split(path.sep).some((seg) => seg.startsWith('.') && seg !== '.'))
        throw new WaLocalError('Recusei o caminho: arquivos e pastas ocultos (começam com ponto) não são lidos nem gravados por aqui.');
    if (mustExist) {
        const st = await stat(real);
        if (!st.isFile())
            throw new WaLocalError('O caminho não é um arquivo comum.');
    }
    return real;
}
const MAGIC_REFUSE = [
    [Buffer.from([0x4d, 0x5a]), 'executável'],
    [Buffer.from([0x7f, 0x45, 0x4c, 0x46]), 'executável'],
    [Buffer.from('#!'), 'script'],
    [Buffer.from('<!DO', 'latin1'), 'página HTML'],
    [Buffer.from('<htm', 'latin1'), 'página HTML'],
    [Buffer.from('<HTM', 'latin1'), 'página HTML'],
];
/** Lê o arquivo local do usuário e devolve { base64, mime, filename } respeitando o teto do tipo. */
export async function readLocalMedia(input, kind, opts = {}) {
    const lim = MEDIA_LIMITS[kind];
    const real = await checkLocalPath(input, opts);
    const ext = path.extname(real).slice(1).toLowerCase();
    if (lim.ext && !lim.ext[ext])
        throw new WaLocalError(`Formato .${ext || '?'} não aceito para ${kind}. Aceitos: ${Object.keys(lim.ext).join(', ')}.`);
    if (!lim.ext && BLOCKED_DOC_EXT.has(ext))
        throw new WaLocalError(`Recusei .${ext}: executáveis, scripts e páginas HTML não são enviados como documento.`);
    // abre sem seguir link no último componente e confere o tamanho no próprio descritor (sem corrida)
    const fh = await open(real, fsc.O_RDONLY | (fsc.O_NOFOLLOW ?? 0));
    try {
        const st = await fh.stat();
        if (!st.isFile())
            throw new WaLocalError('O caminho não é um arquivo comum.');
        if (st.size === 0)
            throw new WaLocalError('O arquivo está vazio.');
        if (st.size > lim.max)
            throw new WaLocalError(`Arquivo grande demais para ${kind}: ${(st.size / MB).toFixed(1)} MB (máximo ${lim.max / MB} MB).`);
        const buf = Buffer.alloc(st.size);
        let off = 0;
        while (off < st.size) {
            const { bytesRead } = await fh.read(buf, off, st.size - off, off);
            if (bytesRead === 0)
                break;
            off += bytesRead;
        }
        const head = buf.subarray(0, 8);
        for (const [sig, what] of MAGIC_REFUSE) {
            if (head.subarray(0, sig.length).equals(sig))
                throw new WaLocalError(`Recusei o arquivo: o conteúdo parece ${what}.`);
        }
        const mime = (lim.ext ? lim.ext[ext] : DOC_MIME[ext]) ?? 'application/octet-stream';
        return { base64: buf.subarray(0, off).toString('base64'), mime, filename: path.basename(real) };
    }
    finally {
        await fh.close();
    }
}
// ——— saída ———
export function redact(text, key, extra = []) {
    let out = String(text);
    for (const x of extra)
        if (typeof x === 'string' && x.length >= 4)
            out = out.split(x).join('[oculto]');
    if (key && key.length >= 4)
        out = out.split(key).join('[chave]');
    // qualquer coisa que pareça uma chave de instância
    return out.replace(/pbwa_[A-Za-z0-9_-]{6,}/g, 'pbwa_…');
}
/** Esconde segredos de qualquer resposta (chaves, tokens, segredos de assinatura) e o token do endereço de entrada do Chatwoot. */
export function scrubSecrets(v) {
    if (Array.isArray(v))
        return v.map(scrubSecrets);
    if (v && typeof v === 'object') {
        const o = {};
        for (const [k, val] of Object.entries(v)) {
            if (isSecretKey(k) && typeof val === 'string' && val !== '')
                o[k] = '[oculto]';
            else if (/url$/i.test(k) && typeof val === 'string')
                o[k] = val.replace(/(\/integrations\/chatwoot\/[^/]+\/)[^/?#\s]+/i, '$1[oculto]');
            else
                o[k] = scrubSecrets(val);
        }
        return o;
    }
    return v;
}
/** Resumo do JSON da API: corta textos longos (base64!), limita listas. */
export function summarize(value, depth = 0) {
    if (typeof value === 'string')
        return value.length > 600 ? value.slice(0, 600) + `… [+${value.length - 600} caracteres]` : value;
    if (Array.isArray(value)) {
        const head = value.slice(0, 40).map((v) => summarize(v, depth + 1));
        if (value.length > 40)
            head.push(`… [+${value.length - 40} itens omitidos]`);
        return head;
    }
    if (value && typeof value === 'object') {
        const o = {};
        for (const [k, v] of Object.entries(value)) {
            o[k] = depth > 6 ? '…' : summarize(v, depth + 1);
        }
        return o;
    }
    return value;
}
const HINTS = {
    invalid_key: 'A chave do WhatsApp está errada ou foi revogada. Gere outra no painel e atualize PROXYBOX_WHATSAPP_KEY.',
    instance_paused: 'O número está pausado pela equipe da ProxyBox.',
    not_connected: 'O número não está conectado. Peça ao usuário para ler o QR no painel.',
    instance_preparing: 'O número ainda está sendo preparado. Tente de novo em alguns minutos.',
    number_not_on_whatsapp: 'Esse número não tem WhatsApp.',
    new_contacts_locked: 'O WhatsApp restringiu contatos novos neste número; só é possível escrever para quem já conversou nos últimos 60 dias (ou grupos).',
    daily_limit: 'O limite do dia acabou. Só volta a enviar depois do prazo indicado.',
    opted_out: 'Esse telefone está na lista "não perturbe": nada foi enviado. Para voltar a enviar, remova-o com whatsapp_optout_remove (com o OK do usuário).',
    confirmation_required: 'A API pediu confirmação explícita para esta ação.',
    already_connected: 'O número já está conectado; não precisa de QR nem de código.',
    optout_limit: 'A lista "não perturbe" chegou ao limite de telefones.',
    interactive_unsupported: 'Lista e carrossel não funcionam: o WhatsApp mostra "mensagem incompatível" para quem recebe. Use botões de resposta, link, copiar ou ligar (provados em aparelho real), ou mande um texto simples.',
    ip_not_allowed: 'O IP de quem chamou não está na lista de IPs permitidos da chave (ajuste api_allowlist). Peça ao dono para incluir este IP no painel.',
    status_disabled: 'O status (stories) está desligado nesta instância. Ele vai para TODOS os contatos; só o dono liga, com status_enabled nos ajustes, ciente disso.',
    too_many_waiters: 'Já há 3 esperas abertas em whatsapp_events_list (wait) nesta instância. Tente de novo em alguns segundos ou use wait menor.',
    approval_queue_full: 'Há 100 mensagens esperando aprovação nesta instância. O dono precisa aprovar ou recusar algumas no painel.',
    approval_chat_full: 'Já há 10 mensagens esperando aprovação para este contato.',
    approval_media_url_only: 'Mensagem que espera aprovação só aceita mídia por media_url (https), não por arquivo local.',
    approval_expired: 'O prazo para aprovar passou; a mensagem não foi enviada.',
    approval_not_pending: 'Esse pedido de aprovação já foi decidido.',
    not_available: 'Este recurso ainda não está disponível (sem preço ativo).',
    forbidden: 'Esta chave ou este assistente não pode fazer isso (por exemplo, aprovar uma mensagem que o próprio assistente pediu).',
    unsupported: 'Este recurso ainda não está disponível nesta instância.',
    engine_unavailable: 'O serviço está fora do ar agora; nada foi enviado.',
};
export function explainApiError(status, json, retryHeader, key) {
    const code = String(json?.error ?? `http_${status}`);
    let msg = String(json?.message ?? '');
    if (!msg && json?.errors && typeof json.errors === 'object') {
        msg = Object.entries(json.errors).map(([f, m]) => `${f}: ${Array.isArray(m) ? m[0] : m}`).join(' · ');
    }
    if (Array.isArray(json?.fields))
        msg += (msg ? ' ' : '') + `Campos: ${json.fields.join(', ')}.`;
    const retry = Number(json?.retry_after ?? retryHeader);
    const parts = [`Não deu certo (HTTP ${status}, erro: ${code}).`];
    if (msg)
        parts.push(msg);
    if (Number.isFinite(retry) && retry > 0)
        parts.push(`Tente de novo em ${retry} s (retry_after: ${retry}).`);
    if (HINTS[code])
        parts.push(HINTS[code]);
    return redact(parts.join(' '), key);
}
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * Chamada HTTP à API. 429: espera o Retry-After (até WA_MAX_AUTO_WAIT_S) e repete UMA vez,
 * com a mesma Idempotency-Key; `daily_limit` nunca repete.
 */
export async function waRequest({ base, key, method, path: apiPath, query, body, idempotencyKey, fetchImpl = fetch, sleep = defaultSleep, userAgent = 'proxybox-mcp', timeoutMs = 120_000 }) {
    const url = new URL(base.replace(/\/+$/, '') + apiPath);
    for (const [k, v] of Object.entries(query ?? {})) {
        if (v === undefined || v === null || v === '')
            continue;
        url.searchParams.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
    }
    const once = async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetchImpl(url, {
                method,
                signal: controller.signal,
                redirect: 'error',
                headers: {
                    Accept: 'application/json',
                    apikey: key,
                    'User-Agent': userAgent,
                    'X-ProxyBox-Client': 'mcp', // o servidor nega ao assistente aprovar o próprio envio
                    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
                    ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
                },
                body: body !== undefined ? JSON.stringify(body) : undefined,
            });
            const text = await res.text();
            let json = null;
            try {
                json = text ? JSON.parse(text) : null;
            }
            catch {
                json = null;
            }
            return { status: res.status, ok: res.ok, json, text, retryHeader: res.headers.get('retry-after') };
        }
        catch (e) {
            const aborted = e?.name === 'AbortError';
            return { status: 0, ok: false, json: null, text: '', network: aborted ? 'timeout' : 'network', retryHeader: null };
        }
        finally {
            clearTimeout(timer);
        }
    };
    let r = await once();
    if (r.status === 429 && r.json?.error !== 'daily_limit') {
        const wait = Number(r.json?.retry_after ?? r.retryHeader);
        const secs = Number.isFinite(wait) && wait > 0 ? wait : 5;
        if (secs <= WA_MAX_AUTO_WAIT_S) {
            await sleep(secs * 1000);
            r = { ...(await once()), retried: true };
        }
    }
    return r;
}
// ——— montagem da chamada ———
const isSendPost = (def) => def.http[0] === 'POST' && def.http[1].startsWith('/messages');
export function buildRequest(def, args, media) {
    const [method, tpl] = def.http;
    const rename = def.rename ?? {};
    const skip = new Set(['confirm', 'media_url', 'media_path', 'schedule_at', 'save_path', 'remove', 'as_text']);
    const used = new Set();
    const apiPath = tpl.replace(/\{(\w+)\}/g, (_, name) => {
        used.add(name);
        return args[name] === undefined ? '' : encodeURIComponent(String(args[name]));
    }).replace(/\/+$/, '');
    const rest = {};
    for (const [k, v] of Object.entries(args)) {
        if (v === undefined || skip.has(k) || used.has(k))
            continue;
        rest[rename[k] ?? k] = v;
    }
    if (def.sendConfirm)
        rest.confirm = true; // a API exige confirm:true no corpo (ex.: logout)
    if (media)
        rest.media = media;
    if (args.schedule_at)
        rest.schedule = { at: args.schedule_at };
    if (method === 'GET' || method === 'DELETE')
        return { method, path: apiPath, query: { ...rest, ...(def.fixedQuery ?? {}) } };
    if (def.noEmptyBody && Object.keys(rest).length === 0)
        return { method, path: apiPath };
    return { method, path: apiPath, body: rest };
}
function previewOf(args) {
    const o = {};
    for (const [k, v] of Object.entries(args)) {
        if (k === 'confirm' || v === undefined)
            continue;
        o[k] = isSecretKey(k) && typeof v === 'string' ? '[oculto]' : typeof v === 'string' && v.length > 200 ? v.slice(0, 200) + '…' : v;
    }
    return o;
}
function localChecks(def, a) {
    for (const f of ['to', 'from']) {
        const v = a[f];
        if (def.cat !== 'read' && typeof v === 'string' && (/[,;\n]/.test(v) || (v.match(/@/g) ?? []).length > 1)) {
            throw new WaLocalError('Um destinatário por chamada. Envio em massa não é permitido por esta ferramenta.');
        }
    }
    if (def.op === 'send.poll' && a.max_answers !== undefined && a.max_answers > a.options.length)
        throw new WaLocalError('max_answers não pode passar do número de opções.');
    if (def.op === 'send.interactive') {
        const need = { reply: ['id', 'text'], url: ['text', 'url'], copy: ['text', 'code'], call: ['text', 'phone'], location: [] };
        for (const b of a.buttons)
            for (const f of need[b.type])
                if (!b[f])
                    throw new WaLocalError(`Botão ${b.type}: falta ${f}.`);
        if (a.buttons.some((b) => b.type === 'location') && a.buttons.length > 1)
            throw new WaLocalError('O botão de localização vai sozinho.');
    }
    if (def.op === 'instance.settings.set' && a.approval_mode === 'off')
        throw new WaLocalError('Recusei: o assistente não pode desligar a aprovação do dono. Peça ao dono para fazer isso no painel.');
    if (a.approval === true && a.media_path)
        throw new WaLocalError('Mensagem que espera aprovação só aceita mídia por media_url (arquivo local não é guardado).');
    if (def.needOne && !def.needOne.some((f) => a[f] !== undefined && a[f] !== ''))
        throw new WaLocalError(`Informe ${def.needOne.join(' ou ')}.`);
    if (def.media) {
        if (a.media_url && a.media_path)
            throw new WaLocalError('Use media_url OU media_path, não os dois.');
        if (!a.media_url && !a.media_path && def.op !== 'group.set_photo')
            throw new WaLocalError('Informe media_url (https) ou media_path (arquivo local).');
        if (def.op === 'group.set_photo') {
            const has = a.media_url || a.media_path;
            if (!has && a.remove !== true)
                throw new WaLocalError('Informe media_url/media_path para trocar a foto, ou remove=true para remover.');
            if (has && a.remove === true)
                throw new WaLocalError('remove=true não combina com uma imagem.');
        }
        if (a.media_url && /^https:\/\/[^/]*@/i.test(a.media_url))
            throw new WaLocalError('O link não pode ter usuário e senha.');
    }
    if (a.schedule_at) {
        if (!Number.isFinite(Date.parse(a.schedule_at)) || !/^\d{4}-\d{2}-\d{2}T/.test(a.schedule_at) || !/(Z|[+-]\d{2}:?\d{2})$/.test(a.schedule_at))
            throw new WaLocalError('schedule_at deve ser data ISO 8601 com fuso, ex.: 2026-11-12T09:00:00-03:00.');
        if (a.media_path)
            throw new WaLocalError('Mensagem agendada com mídia só aceita media_url (arquivo local não é guardado).');
    }
}
/**
 * Registra as ferramentas no servidor MCP. `ctx.getKey()` lê a chave na hora da chamada.
 * Devolve os nomes registrados.
 */
export function registerWhatsappTools(server, ctx) {
    const names = [];
    for (const def of D) {
        const confirmRequired = def.confirm === true;
        const shape = confirmRequired ? { ...def.shape, confirm: CONFIRM } : def.shape;
        const description = (STABLE_OPS.has(def.op) ? '' : BETA) + def.desc + (confirmRequired ? ' ' + (def.warn ?? WARN) : '');
        server.registerTool(def.name, { description, inputSchema: shape, annotations: def.hint }, (async (args) => {
            const key = (ctx.getKey?.() ?? '').trim();
            const extra = Object.entries(args ?? {}).filter(([k, v]) => isSecretKey(k) && typeof v === 'string').map(([, v]) => v);
            const text = (t, isError = false) => ({ content: [{ type: 'text', text: redact(t, key, extra) }], ...(isError ? { isError: true } : {}) });
            try {
                if (!key)
                    return text(NO_KEY_MESSAGE, true);
                if (!/^[\x21-\x7e]+$/.test(key))
                    return text('A chave em PROXYBOX_WHATSAPP_KEY tem caracteres inválidos. Cole de novo a chave que aparece no painel (começa com pbwa_).', true);
                const needsConfirm = confirmRequired || (def.confirmWhen ? def.confirmWhen(args) : false);
                if (needsConfirm && args.confirm !== true) {
                    return text(`Confirmação necessária — NADA foi feito.\nPergunte ao usuário se pode executar ${def.name} com estes dados e só então chame de novo com confirm=true:\n${JSON.stringify(previewOf(args), null, 2)}`);
                }
                const baseUrl = (ctx.base || WA_DEFAULT_BASE).trim();
                if (!/^https:\/\//i.test(baseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(baseUrl)) {
                    return text('PROXYBOX_WHATSAPP_BASE precisa ser https (http só para localhost).', true);
                }
                localChecks(def, args);
                if (ctx.remote && (args.media_path || args.save_path)) {
                    return text('Neste modo (MCP remoto) não há acesso a arquivos do seu computador. Use media_url (link https público) para enviar mídia e não use save_path; o conteúdo baixado volta na resposta.', true);
                }
                let media;
                if (def.media && (args.media_url || args.media_path)) {
                    media = args.media_path
                        ? await readLocalMedia(args.media_path, def.media.kind, ctx.pathOpts)
                        : { url: args.media_url };
                }
                const req = buildRequest(def, args, media);
                const r = await waRequest({
                    base: baseUrl, key, ...req,
                    idempotencyKey: isSendPost(def) ? 'mcp-' + randomUUID() : undefined,
                    fetchImpl: ctx.fetchImpl, sleep: ctx.sleep, userAgent: ctx.userAgent,
                });
                if (r.network) {
                    return text(r.network === 'timeout'
                        ? 'A API não respondeu a tempo. Para envios, confira se a mensagem saiu (whatsapp_chat_messages) antes de repetir.'
                        : 'Não consegui falar com a API de WhatsApp da ProxyBox agora. Verifique a internet e PROXYBOX_WHATSAPP_BASE.', true);
                }
                if (!r.ok) {
                    return text(explainApiError(r.status, r.json, r.retryHeader, key) + (r.retried ? ' (já tentei de novo uma vez)' : ''), true);
                }
                if (r.json === null)
                    return text('A API respondeu em formato inesperado (não é JSON).', true);
                let data = r.json;
                let note = r.status === 202 ? 'Agendado.' : 'Feito.';
                if (r.status === 202 && data && typeof data === 'object' && data.approval_id !== undefined)
                    note = `A mensagem espera a aprovação do dono no painel (approval_id: ${data.approval_id}). NADA foi enviado ainda. Este assistente não pode aprovar: avise o usuário; acompanhe com whatsapp_approvals_get.`;
                data = scrubSecrets(data);
                if (def.op === 'integrations.bot.set' && JSON.stringify(r.json).match(/signing_secret/i))
                    note += ' (Se a API gerou um segredo de assinatura, ele só aparece uma vez e não é mostrado aqui; defina o seu em signing_secret ou veja no painel.)';
                if (def.image)
                    return qrResult(data, args.as_text === true, key);
                if (def.describe === 'instance')
                    note = describeInstance(data) || note;
                if (def.saveable) {
                    const saved = await handleDownload(data, args.save_path, ctx.pathOpts);
                    data = saved.data;
                    note = saved.note ?? note;
                }
                return text(`${note}\n${JSON.stringify(summarize(data), null, 2)}`);
            }
            catch (e) {
                if (e instanceof WaLocalError)
                    return text(e.message, true);
                return text('Algo inesperado aconteceu: ' + String(e?.message ?? e).slice(0, 300), true);
            }
        }));
        names.push(def.name);
    }
    return names;
}
/** QR: imagem MCP quando possível; senão (as_text) o base64 resumido. NAO-PROVADO: nome exato do campo na API real. */
export function qrResult(json, asText, key) {
    const b64 = typeof json?.png_base64 === 'string' ? json.png_base64.replace(/^data:image\/png;base64,/, '') : '';
    const meta = { ...json };
    delete meta.png_base64;
    if (b64) meta.png_bytes = Math.floor((b64.length * 3) / 4);
    const info = JSON.stringify(summarize(meta), null, 2);
    const okB64 = /^[A-Za-z0-9+/=\r\n]+$/.test(b64) && b64.length > 100 && b64.length < 2_000_000;
    if (!b64 || !okB64)
        return { content: [{ type: 'text', text: redact('A API não devolveu um QR utilizável agora (número já conectado ou QR ainda sendo gerado).\n' + info, key) }], isError: true };
    if (asText)
        return { content: [{ type: 'text', text: redact(`QR em base64 (PNG), resumido: ${b64.slice(0, 60)}… [${b64.length} caracteres]. Salve a imagem inteira pela API se precisar.\n${info}`, key) }] };
    return {
        content: [
            { type: 'text', text: redact('QR para ler com o celular do número (WhatsApp → Aparelhos conectados). Vale por pouco tempo e só o dono do número deve ler.\n' + info, key) },
            { type: 'image', data: b64.replace(/\s+/g, ''), mimeType: 'image/png' },
        ],
    };
}
/** Frases em português sobre sinal, passkey e dica do QR em GET /instance. NAO-PROVADO: o campo pode estar em instance.* ou na raiz. */
export function describeInstance(json) {
    const src = (k) => json?.instance?.[k] ?? json?.[k];
    const lines = [];
    const signal = src('signal');
    if (signal && typeof signal === 'object') {
        const lvl = { ok: 'ok', warn: 'atenção', bad: 'ruim' }[signal.level] ?? String(signal.level ?? '?');
        lines.push(`Sinal do número: ${lvl}${signal.label ? ' — ' + signal.label : ''}${signal.until ? ' (até ' + signal.until + ')' : ''}.`);
    }
    else if (signal === null) {
        lines.push('Sinal do número: sem alerta.');
    }
    const passkey = src('passkey');
    if (typeof passkey === 'boolean')
        lines.push(passkey ? 'Passkey: ATIVA no WhatsApp deste número (a configuração é feita no painel; pode atrapalhar a ligação por QR).' : 'Passkey: não ativa.');
    const hint = src('qr_hint');
    if (hint)
        lines.push('Dica para ligar: ' + (typeof hint === 'string' ? hint : JSON.stringify(hint)));
    return lines.length ? 'Feito.\n' + lines.join('\n') : '';
}
/** message.download: nunca joga o base64 no chat; grava em arquivo só se o usuário deu o caminho. */
async function handleDownload(json, savePath, pathOpts) {
    const holder = json?.data && typeof json.data === 'object' ? json.data : json;
    const b64 = holder && typeof holder.base64 === 'string' ? holder.base64 : null;
    if (!b64)
        return { data: json };
    const bytes = Buffer.from(b64, 'base64');
    const copy = { ...json };
    const inner = holder === json ? copy : (copy.data = { ...json.data });
    delete inner.base64;
    inner.base64_bytes = bytes.length;
    if (!savePath)
        return { data: copy, note: 'Mídia encontrada (conteúdo não mostrado aqui; use save_path para salvar).' };
    if (bytes.length > 16 * MB)
        throw new WaLocalError('Mídia maior que 16 MB; não gravei.');
    const real = await checkLocalPath(savePath, { ...(pathOpts ?? {}), mustExist: false });
    let fh;
    try {
        fh = await open(real, fsc.O_WRONLY | fsc.O_CREAT | fsc.O_EXCL | (fsc.O_NOFOLLOW ?? 0), 0o600);
    }
    catch (e) {
        throw new WaLocalError(e?.code === 'EEXIST' ? 'Já existe um arquivo nesse caminho; não sobrescrevo.' : 'Não consegui gravar nesse caminho.');
    }
    try {
        await fh.writeFile(bytes);
    }
    finally {
        await fh.close();
    }
    inner.saved_to = real;
    return { data: copy, note: `Mídia salva em ${real}.` };
}
export const NO_KEY_MESSAGE = 'Nada foi enviado: falta a chave do WhatsApp. Crie a chave da sua instância no painel da ProxyBox (WhatsApp → API) e coloque-a na variável de ambiente PROXYBOX_WHATSAPP_KEY na configuração do MCP, assim:\n' +
    '"env": { "PROXYBOX_WHATSAPP_KEY": "pbwa_..." }\n' +
    'Depois reinicie o programa (Claude, Cursor…). / The WhatsApp key is missing: set PROXYBOX_WHATSAPP_KEY in the MCP config and restart.';
