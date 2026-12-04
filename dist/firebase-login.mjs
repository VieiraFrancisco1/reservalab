import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  browserSessionPersistence,
  EmailAuthProvider,
  initializeAuth,
  onIdTokenChanged,
  sendPasswordResetEmail,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { escapeHtml, icon, loginCalendarCard } from './ui.mjs';

const roles = new Map([
  ['coordinator', 'Coordenação'],
  ['professor', 'Docente'],
  ['receptionist', 'Recepção'],
]);
const resetNotice = 'Se o e-mail estiver cadastrado, você receberá as instruções para redefinir a senha.';

function authMessage(error) {
  switch (error.code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/user-disabled':
      return 'Não foi possível entrar. Confira o e-mail e a senha.';
    case 'auth/too-many-requests':
      return 'Aguarde alguns instantes antes de tentar novamente.';
    default:
      return 'Não foi possível concluir a solicitação. Tente novamente.';
  }
}

function formAlert(form, message) {
  const alert = form.querySelector('[role="alert"]');
  alert.textContent = message;
  alert.hidden = !message;
}

export function startFirebaseLogin(config, { agenda = false } = {}) {
  const auth = initializeAuth(initializeApp(config), { persistence: browserSessionPersistence });
  auth.languageCode = 'pt-BR';
  const app = document.querySelector('#app');
  const modal = document.querySelector('#modal');
  let renderVersion = 0;
  let agendaUser = null;

  function renderCard(content) {
    app.innerHTML = `<main id="main" class="login-page">${loginCalendarCard(content)}</main>`;
  }

  function openRecovery(email) {
    modal.innerHTML = `<div class="modal-body">
      <h2 id="modal-title">Redefinir senha</h2>
      <p class="modal-subtitle">Informe o e-mail da sua conta no ReservaLab.</p>
      <form>
        <div class="field"><label for="recovery-email">E-mail</label>
          <input id="recovery-email" name="email" type="email" autocomplete="email" required>
        </div>
        <div class="form-error" role="alert" hidden></div>
        <p class="modal-subtitle" role="status"></p>
        <div class="modal-actions">
          <button type="button" class="button secondary">Voltar</button>
          <button type="submit" class="button primary">Enviar instruções</button>
        </div>
      </form>
    </div>`;
    const form = modal.querySelector('form');
    const input = form.elements.email;
    input.value = email;
    const submit = form.querySelector('[type="submit"]');
    const status = form.querySelector('[role="status"]');
    form.querySelector('[type="button"]').addEventListener('click', () => modal.close());
    form.addEventListener('submit', async event => {
      event.preventDefault();
      submit.disabled = true;
      formAlert(form, '');
      status.textContent = '';
      try {
        await sendPasswordResetEmail(auth, input.value.trim());
        status.textContent = resetNotice;
      } catch (error) {
        if (error.code === 'auth/user-not-found') status.textContent = resetNotice;
        else formAlert(form, authMessage(error));
      } finally {
        submit.disabled = false;
      }
    });
    modal.showModal();
  }

  function renderLogin(message = '') {
    renderCard(`<form id="login-form">
      <div class="field"><label for="login-email" class="sr-only">E-mail</label>
        <div class="login-control">
          ${icon('mail')}
          <input id="login-email" name="email" type="email" autocomplete="username" placeholder="E-mail" required>
        </div>
      </div>
      <div class="field login-password"><label for="login-password" class="sr-only">Senha</label>
        <div class="login-password-input login-control">
          ${icon('lock')}
          <input id="login-password" name="password" type="password" autocomplete="current-password" placeholder="Senha" required>
          <button type="button" class="login-password-toggle" aria-label="Mostrar senha"
            aria-controls="login-password" aria-pressed="false">${icon('eye')}</button>
        </div>
      </div>
      <button type="button" class="text-button login-recovery">Esqueceu a senha?</button>
      <div class="form-error" role="alert" hidden></div>
      <button type="submit" class="button primary login-submit">${icon('sign-in')} Entrar</button>
    </form>`);
    const form = app.querySelector('form');
    formAlert(form, message);
    const password = form.elements.password;
    const toggle = form.querySelector('.login-password-toggle');
    toggle.addEventListener('click', () => {
      const visible = password.type === 'password';
      password.type = visible ? 'text' : 'password';
      toggle.setAttribute('aria-pressed', String(visible));
      toggle.innerHTML = icon(visible ? 'eye-off' : 'eye');
    });
    form.querySelector('.login-recovery').addEventListener('click', () => openRecovery(form.elements.email.value.trim()));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      formAlert(form, '');
      try {
        await signInWithEmailAndPassword(auth, form.elements.email.value.trim(), password.value);
        password.value = '';
      } catch (error) {
        formAlert(form, authMessage(error));
        submit.disabled = false;
      }
    });
  }

  function renderAccount(user, role) {
    renderCard(`<div class="account-fields login-account">
      <h2>${role ? 'Acesso confirmado' : 'Perfil pendente'}</h2>
      <p>${escapeHtml(user.email)}</p>
      <p>${role ? `Perfil: <strong>${role}</strong>` : 'A coordenação precisa liberar o seu perfil.'}</p>
      <p class="form-error" role="alert" hidden></p>
      <button type="button" class="button secondary">Sair</button>
    </div>`);
    const button = app.querySelector('button');
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        await signOut(auth);
      } catch (error) {
        formAlert(app, authMessage(error));
        button.disabled = false;
      }
    });
  }

  onIdTokenChanged(auth, async user => {
    if (agendaUser) {
      if (!user || user.uid !== agendaUser) window.location.reload();
      return;
    }
    const version = ++renderVersion;
    if (modal.open) modal.close();
    if (!user) {
      renderLogin();
      return;
    }
    try {
      const { claims } = await user.getIdTokenResult();
      if (version !== renderVersion) return;
      const role = roles.get(claims.role);
      if (!agenda || !role) {
        renderAccount(user, role);
        return;
      }
      const { prepareInstitutionalAgenda, installInstitutionalAgenda } = await import('./agenda-runtime.mjs');
      const runtime = await prepareInstitutionalAgenda(user, {
        signOut: () => signOut(auth),
        async changePassword(currentPassword, newPassword) {
          try {
            await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, currentPassword));
            await updatePassword(user, newPassword);
          } catch (error) {
            throw new Error(['auth/wrong-password', 'auth/invalid-credential'].includes(error.code)
              ? 'Confira sua senha atual.' : 'Não foi possível alterar a senha. Tente novamente.');
          }
        },
      });
      if (version !== renderVersion) return;
      installInstitutionalAgenda(runtime);
      agendaUser = user.uid;
      await import('./app.mjs');
    } catch (error) {
      if (version === renderVersion) {
        agendaUser = null;
        renderLogin(error.status ? error.message : authMessage(error));
      }
    }
  });
}
