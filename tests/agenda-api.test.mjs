import test from 'node:test';
import assert from 'node:assert/strict';
import agenda from '../api/agenda.mjs';

const endpoint = 'https://reservalab-ifce-bv.vercel.app/api/agenda';
const official = 'https://reservalab-ifce.web.app';
const old = 'https://reservalabb.web.app';

for (const origin of [official, old]) {
  test(`aceita preflight de ${origin}`, async () => {
    const response = await agenda.fetch(new Request(endpoint, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
    }));
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
    assert.match(response.headers.get('Access-Control-Allow-Headers'), /Authorization/i);
    assert.match(response.headers.get('Vary'), /Origin/i);
  });
}
test('rejeita origens externas sem conceder CORS', async () => {
  const response = await agenda.fetch(new Request(endpoint, {
    method: 'OPTIONS', headers: { Origin: 'https://externo.example' },
  }));
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
});
test('o endereço oficial não dá acesso à agenda sem autenticação', async () => {
  const response = await agenda.fetch(new Request(endpoint, { headers: { Origin: official } }));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), official);
});
test('rejeita conteúdo inválido antes de acessar o Firebase', async () => {
  const response = await agenda.fetch(new Request(endpoint, {
    method: 'POST', headers: { Origin: official, Authorization: 'Bearer teste', 'Content-Type': 'application/json' }, body: '{',
  }));
  assert.equal(response.status, 400);
});
