import { json } from './http.js';
import { countRecentScreenings, createLeadPage, findRecentDuplicate, uploadLeadAttachment } from './notion.js';
import { startScreening } from './screening.js';
import { validateLead } from './validate.js';
import { recordArrival } from './marketing/arrivals.js';

const MAX_FILE = 20 * 1024 * 1024;
const MAX_FILES = 5;
const MAX_TOTAL_FILES = 20 * 1024 * 1024;
const MAX_BODY = MAX_TOTAL_FILES + 100_000;
const FILE_TYPES = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain', zip: 'application/zip', ai: 'application/postscript', psd: 'image/vnd.adobe.photoshop',
};

async function readSubmission(request) {
  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return { error: 'too_large', status: 413 };
    try { return { body: JSON.parse(raw), attachment: null }; }
    catch { return { error: 'invalid_json', status: 400 }; }
  }

  let data;
  try { data = await request.formData(); }
  catch { return { error: 'invalid_multipart', status: 400 }; }
  let body;
  try { body = JSON.parse(data.get('lead') || ''); }
  catch { return { error: 'invalid_json', status: 400 }; }

  const files = data.getAll('attachment').filter((file) => typeof file !== 'string' && file.name);
  if (files.length > MAX_FILES) return { error: 'too_many_files', status: 400 };
  if (files.some((file) => file.size > MAX_FILE) || files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_FILES) {
    return { error: 'file_too_large', status: 413 };
  }
  const attachments = [];
  for (const file of files) {
    const filename = file.name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 180);
    const extension = filename.split('.').pop().toLowerCase();
    if (!filename || !FILE_TYPES[extension]) return { error: 'unsupported_file_type', status: 415 };
    attachments.push({ file, filename, contentType: FILE_TYPES[extension] });
  }
  return { body, attachments };
}

async function acquireLock(lead) {
  const data = new TextEncoder().encode(`${lead.contactEmail}|${lead.companyName.toLowerCase()}`);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const key = new Request(`https://intake-lock.invalid/${hash}`);
  if (await caches.default.match(key)) return false;
  await caches.default.put(key, new Response('1', { headers: { 'Cache-Control': 'max-age=60' } }));
  return true;
}

async function autoScreen(env, pageId, lead) {
  const cap = Number(env.DAILY_AUTO_SCREEN_CAP);
  if ((await countRecentScreenings(env, cap)) >= cap) return;
  await startScreening(env, pageId, lead);
}

export async function handleIntake(request, env, ctx) {
  if (request.headers.get('Origin') !== env.ALLOWED_ORIGIN) return json({ error: 'forbidden' }, 403);
  const cors = { 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, Vary: 'Origin' };

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
      },
    });
  }
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
  if (env.INTAKE_ENABLED !== 'true' || !env.NOTION_TOKEN) return json({ error: 'unavailable' }, 503, cors);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const { success } = await env.INTAKE_LIMITER.limit({ key: ip });
  if (!success) return json({ error: 'rate_limited' }, 429, { ...cors, 'Retry-After': '60' });

  if (Number(request.headers.get('Content-Length')) > MAX_BODY) return json({ error: 'too_large' }, 413, cors);
  const submission = await readSubmission(request);
  if (submission.error) return json({ error: submission.error }, submission.status, cors);
  const body = submission.body;

  if (body && body.nickname) return json({ ok: true }, 202, cors); // honeypot: pretend success

  const { lead, errors } = validateLead(body);
  if (errors) return json({ error: 'validation', fields: errors }, 400, cors);

  try {
    if (!(await acquireLock(lead)) || (await findRecentDuplicate(env, lead))) {
      return json({ ok: true }, 202, cors);
    }
    const uploaded = [];
    for (const attachment of submission.attachments || []) {
      uploaded.push(await uploadLeadAttachment(env, attachment));
    }
    const pageId = await createLeadPage(env, lead, uploaded);
    // Marketing attribution is a side record: it never blocks or fails the request.
    if (env.MARKETING_DB) {
      ctx.waitUntil(recordArrival(env, env.ALLOWED_ORIGIN, body.came_from).catch((e) => console.error('arrival', e.message)));
    }
    if (env.AUTO_SCREEN === 'true') {
      ctx.waitUntil(autoScreen(env, pageId, lead).catch((e) => console.error('autoScreen', e.message)));
    }
  } catch (error) {
    console.error('intake', error.message);
    return json({ error: 'server_error' }, 500, cors);
  }
  return json({ ok: true }, 202, cors);
}
