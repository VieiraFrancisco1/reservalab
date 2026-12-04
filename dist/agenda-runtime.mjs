import * as demoStore from './store.mjs';
import { demoUsers } from './demo-profiles.mjs';

export let institutionalAgenda = null;

export const readBookings = () => institutionalAgenda?.state.bookings ?? demoStore.readBookings();
export const readSettings = () => institutionalAgenda?.state.settings ?? demoStore.readSettings();
export const readSession = () => institutionalAgenda?.state.actorId ?? demoStore.readSession();
export const listProfiles = ({ includeDisabled = false } = {}) => institutionalAgenda
  ? institutionalAgenda.state.users.filter(user => includeDisabled || !user.disabled)
  : demoUsers({ includeDisabled });
export const readNotifications = recipient => institutionalAgenda?.state.notifications ?? demoStore.readNotifications(recipient);
export const subscribe = callback => institutionalAgenda ? institutionalAgenda.subscribe(callback) : demoStore.subscribe(callback);

export async function prepareInstitutionalAgenda(user, session) {
  const endpoint = 'https://reservalab-ifce-bv.vercel.app/api/agenda';
  const listeners = new Set();
  let pendingWrites = 0;
  let version = 0;
  let writeQueue = Promise.resolve();

  async function request(action) {
    const token = await user.getIdToken();
    const response = await fetch(endpoint, {
      method: action ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(action ? { 'Content-Type': 'application/json' } : {}) },
      body: action ? JSON.stringify(action) : undefined,
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(25000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || 'A agenda está indisponível. Tente novamente.');
      error.status = response.status;
      error.conflict = data.conflict;
      throw error;
    }
    return data;
  }

  const runtime = {
    state: await request(),
    signOut: session.signOut,
    changePassword: session.changePassword,
    subscribe(callback) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    async perform(action) {
      pendingWrites += 1;
      version += 1;
      const pending = writeQueue.then(async () => {
        const { state, result } = await request(action);
        runtime.state = state;
        return result;
      });
      writeQueue = pending.catch(() => {});
      return pending.catch(async error => {
        if (error.status === 401) await session.signOut();
        throw error;
      }).finally(() => {
        pendingWrites -= 1;
        version += 1;
      });
    },
    async refresh() {
      if (pendingWrites || document.hidden) return;
      const started = version;
      const data = await request();
      if (started !== version || pendingWrites) return;
      runtime.state = data;
      listeners.forEach(listener => listener(data.bookings));
    },
  };
  return runtime;
}

export function installInstitutionalAgenda(runtime) {
  institutionalAgenda = runtime;
  function refresh() {
    void runtime.refresh().catch(error => {
      if (error.status === 401 || error.status === 403) void runtime.signOut().catch(() => {});
    });
  }
  window.addEventListener('focus', refresh);
  window.setInterval(refresh, 90000);
}
