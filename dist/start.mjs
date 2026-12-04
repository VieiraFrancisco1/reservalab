import { firebaseConfig, firebaseLoginEnabled } from './firebase-config.mjs';

const firebaseLoginPreview = new URLSearchParams(window.location.search).has('teste-login');
const firebaseAgendaPreview = new URLSearchParams(window.location.search).has('teste-agenda');
const firebaseSite = window.location.hostname === `${firebaseConfig.projectId}.firebaseapp.com` ||
  new RegExp(`^${firebaseConfig.projectId}(?:--[a-z0-9-]+)?\\.web\\.app$`).test(window.location.hostname);
const institutionalAgenda = window.location.hostname === 'reservalab-ifce.web.app' || firebaseLoginEnabled || firebaseSite || firebaseAgendaPreview;
const start = institutionalAgenda || firebaseLoginPreview
  ? import('./firebase-login.mjs').then(({ startFirebaseLogin }) => startFirebaseLogin(firebaseConfig, { agenda: institutionalAgenda && !firebaseLoginPreview }))
  : import('./app.mjs?v=lote11');

start.catch(error => {
  console.error('ReservaLab startup', error);
  const main = document.querySelector('#main');
  if (!main) return;
  main.setAttribute('aria-busy', 'false');
  main.innerHTML = `<section class="empty-state" role="alert">
    <h1>Não foi possível carregar o ReservaLab</h1>
    <p>Verifique sua conexão e tente novamente.</p>
    <a class="button primary" href="./">Recarregar</a>
  </section>`;
});

// RESERVALAB_LOTE_11_V1
const splash = document.getElementById('reservalab-splash');
if (splash) {
  // Starts in parallel with login; no delay is added to authentication requests.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const remaining = reduced ? 0 : Math.max(0, 2000 - performance.now());
  setTimeout(() => { splash.classList.add('splash-leave'); setTimeout(() => splash.remove(), reduced ? 0 : 180); }, Math.max(0, remaining - (reduced ? 0 : 180)));
}
