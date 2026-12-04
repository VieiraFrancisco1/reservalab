import { getFirebaseServices } from '../server/firebase-admin.mjs';
import { createFirebaseAgendaApi } from '../server/firebase-agenda-api.mjs';

let handler;

async function agenda(req) {
  const origin = req.headers.get('origin');
  const allowed = origin === 'https://reservalab-ifce-bv.vercel.app' ||
    /^https:\/\/reservalabb(?:--[a-z0-9-]+)?\.web\.app$/.test(origin ?? '') ||
    origin === 'https://reservalabb.firebaseapp.com';
  const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' });
  const fail = (error, status) => Response.json({ error }, { status, headers });
  if (origin && !allowed) {
    return fail('Origem não autorizada.', 403);
  }
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  if (req.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    return new Response(null, { status: 204, headers });
  }
  if (!['GET', 'POST'].includes(req.method)) return fail('Método inválido.', 405);
  const authorization = req.headers.get('authorization');
  if (!authorization) return fail('Entre no ReservaLab novamente.', 401);
  let action;
  if (req.method === 'POST') {
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type') ?? '')) {
      return fail('Envie os dados em JSON.', 415);
    }
    const text = await req.text();
    if (text.length > 262144) return fail('Os dados enviados são grandes demais.', 413);
    try { action = JSON.parse(text); }
    catch { return fail('Os dados enviados são inválidos.', 400); }
  }
  if (!handler) {
    try {
      const services = getFirebaseServices();
      if (!services) return fail('A conexão institucional com o Firebase ainda não foi configurada.', 503);
      handler = createFirebaseAgendaApi(services);
    } catch (error) {
      console.error('Configuração do Firebase:', error.code ?? error.name);
      return fail('A conexão institucional com o Firebase está indisponível.', 503);
    }
  }
  const response = await handler({ authorization, method: req.method, action });
  for (const [key, value] of headers) response.headers.set(key, value);
  return response;
}

export default { fetch: agenda };
