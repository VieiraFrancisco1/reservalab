import { seedBookings, DEFAULT_AGENDA } from './domain.mjs';

// Reservas e avisos são persistidos juntos na demonstração deste navegador.
const KEY = 'reservalab:agenda:v2';
const LEGACY_KEY = 'reservalab:bookings:v1';
export const SESSION_KEY = 'reservalab:demo-user:v1';
let fallback = null;

function validBooking(booking) {
  return booking && ['id', 'date', 'lab', 'slot', 'teacher'].every(key => typeof booking[key] === 'string');
}

function readAgenda() {
  if (fallback) return fallback;
  try {
    const stored = localStorage.getItem(KEY);
    if (stored) {
      const state = JSON.parse(stored);
      if (Array.isArray(state.bookings) && Array.isArray(state.notifications)) {
        return { ...state, bookings: state.bookings.filter(validBooking), settings: state.settings ?? DEFAULT_AGENDA };
      }
    }
    const raw = localStorage.getItem(LEGACY_KEY);
    const legacy = raw ? JSON.parse(raw) : null;
    const state = { bookings: Array.isArray(legacy) ? legacy.filter(validBooking) : seedBookings(), notifications: [], settings: DEFAULT_AGENDA };
    saveAgenda(state);
    return state;
  } catch {
    return fallback ??= { bookings: seedBookings(), notifications: [], settings: DEFAULT_AGENDA };
  }
}

function saveAgenda(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    fallback = null;
    return true;
  } catch {
    fallback = state;
    return false;
  }
}

export const readBookings = () => readAgenda().bookings;

export const readSettings = () => readAgenda().settings;

export function writeBookings(bookings, notifications = [], settings = readSettings()) {
  return saveAgenda({ bookings, notifications: [...readAgenda().notifications, ...notifications], settings });
}

export function readNotifications(recipient) {
  return readAgenda().notifications.filter(notice => notice?.recipient === recipient).reverse();
}

export function markNotificationsRead(recipient) {
  const state = readAgenda();
  if (!state.notifications.some(notice => notice?.recipient === recipient && !notice.readAt)) return;
  const readAt = new Date().toISOString();
  saveAgenda({ ...state, notifications: state.notifications.map(notice =>
    notice?.recipient === recipient && !notice.readAt ? { ...notice, readAt } : notice) });
}

export function readSession() { try { return sessionStorage.getItem(SESSION_KEY); } catch { return null; } }
export function writeSession(id) { try { id ? sessionStorage.setItem(SESSION_KEY, id) : sessionStorage.removeItem(SESSION_KEY); } catch { /* Session remains in memory. */ } }
export function subscribe(callback) {
  const listener = event => { if (event.key === KEY) callback(readBookings()); };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}
