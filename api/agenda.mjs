import * as original from '../server/agenda-cors-original.mjs';

// Allow exactly the new Firebase Hosting site, preserving the original
// handler's authentication, authorization, validations and other origins.
const newOrigin = 'https://reservalab-ifce.web.app';
const originalOrigin = 'https://reservalabb.web.app';
const handler = original.default;
function invoke(request) {
  if (typeof handler?.fetch === 'function') return handler.fetch(request);
  if (typeof handler === 'function') return handler(request);
  if (typeof original.fetch === 'function') return original.fetch(request);
  throw new Error('Agenda API export not recognized');
}
async function fetchAgenda(request) {
  if (request.headers.get('origin') !== newOrigin) return invoke(request);
  const headers = new Headers(request.headers);
  headers.set('Origin', originalOrigin);
  const response = await invoke(new Request(request, { headers }));
  const outgoing = new Headers(response.headers);
  if (outgoing.get('Access-Control-Allow-Origin') === originalOrigin) {
    outgoing.set('Access-Control-Allow-Origin', newOrigin);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: outgoing });
}
export default { fetch: fetchAgenda };
