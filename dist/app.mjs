import { LABS, addDays, dateObject, userById, labById, slotById as lookupSlot, todayKey, availableDates as bookableDates, defaultDate as firstAgendaDate, isPast as slotIsPast, isPastBooking, bookingTimes, formatDate, bookingAt, applyBooking, cancelBooking, findTeacherConflict as teacherConflictFor, bookingNotice, reviseAgenda, applyWeeklyBookings } from './domain.mjs';
import { writeBookings, writeSession, markNotificationsRead } from './store.mjs';
import { institutionalAgenda, listProfiles, readBookings, readSession, subscribe, readNotifications, readSettings } from './agenda-runtime.mjs';
import { escapeHtml as h, icon, loginCalendarCard, statusPill } from './ui.mjs';
import { avatar, mountProfileEditor, photoDataUrl } from './profile.mjs';
import { addDemoTeacher, authenticateDemoUser, changeDemoPassword, manageDemoTeacher, saveTeachingAssignments, subscribeDemoProfiles, updateDemoProfile } from './demo-profiles.mjs';
import { checkInstitutionalAccess, showInstitutionalAccess } from './institutional.mjs';

const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);
const dateShort = date => formatDate(date, { day: '2-digit', month: 'short' }).replace('.', '').replace(' de ', ' ');
const dateLong = date => capitalize(formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' }));
const getDemoUser = id => userById(id, users);
const professorName = id => getDemoUser(id)?.name ?? retiredUsers.find(user => user.id === id)?.name ?? 'Professor';
const roleLabel = user => ({ coordinator: 'Coordenação', professor: 'Docente', receptionist: 'Recepção' })[user.role];
const app = document.querySelector('#app');
const modal = document.querySelector('#modal');
let bookings = readBookings();
let agenda = readSettings();
let users = listProfiles();
let retiredUsers = listProfiles({ includeDisabled: true }).filter(user => user.disabled);
const availableDates = () => bookableDates(new Date(), agenda.weeks);
const defaultDate = () => firstAgendaDate(new Date(), agenda);
const slotById = id => lookupSlot(id, agenda.slots);
const isPast = (date, id) => slotIsPast(date, id, new Date(), agenda.slots);
const pastBooking = booking => isPastBooking(booking, new Date(), agenda.slots);
const findTeacherConflict = (items, data, id) => teacherConflictFor(items, data, id, agenda.slots);
let currentUser = getDemoUser(readSession());
let page = 'home';
let labId = '1';
let selectedDate = defaultDate();
let period = 'Todos';
let reservationLab = 'all';
let reservationDate = 'all';
let reservationScope = 'all';
let reservationTeacher = 'all'; // RESERVALAB_LOTE_11_V1
let bookingContext = null;
let draggedBooking = null;
let highlightedSlot = null;
let toastTimer;
let disposeProfile = null;
let institutionalAvailable = false;

function brand() {
  return `<img class="reservalab-logo" src="./reservalab-header.svg?v=logo17" width="240" height="84" alt="ReservaLab">
    <span class="sr-only">IFCE · Boa Viagem</span>`;
}

function toast(message, error = false) {
  clearTimeout(toastTimer);
  const element = document.querySelector('#toast');
  element.textContent = message;
  element.className = `visible ${error ? 'error' : ''}`;
  toastTimer = setTimeout(() => { element.className = ''; }, 4500);
}
function navigate(target) {
  if (location.hash === '#' + target) route();
  else location.hash = target;
}
function route() {
  const parts = location.hash.slice(1).split('/');
  page = parts[0] === 'reservas' ? 'reservas'
    : parts[0] === 'administracao' && currentUser?.role === 'coordinator' ? 'administracao' : 'home';
  if (parts[0] === 'agenda') {
    if (labById(parts[1])) labId = parts[1];
    if (availableDates().includes(parts[2])) selectedDate = parts[2];
  }
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}
function selectAgenda(lab, date) {
  labId = lab; selectedDate = date; page = 'home';
  history.replaceState(null, '', '#agenda/' + labId + '/' + selectedDate);
  render();
}
function disposeModalProfile() {
  disposeProfile?.();
  disposeProfile = null;
}
function closeModal() { disposeModalProfile(); modal.close(); bookingContext = null; }
function showModal(html, large = false) {
  disposeModalProfile();
  if (modal.open) modal.close();
  modal.className = large ? 'wide-modal' : '';
  modal.innerHTML = `<div class="modal-body">${html}</div>`;
  modal.showModal();
  return modal;
}
const closeButton = () => `<button type="button" class="modal-close" data-action="close" aria-label="Fechar janela">${icon('close')}</button>`;
const profileDescription = user => user.role === 'coordinator'
  ? 'Pode gerenciar reservas nos três laboratórios.'
  : 'Pode reservar, editar e cancelar suas próprias reservas.';

function loginView() {
  const firstProfile = users.find(user => user.role === 'professor') ?? users[0];
  const firstProfileNeedsPassword = Boolean(firstProfile?.passwordRequired);
  app.innerHTML = `<main id="main" class="login-page">
    ${loginCalendarCard(`<form id="login-form">
          <label for="demo-profile">Perfil de demonstração</label>
          <div class="select-wrap"><select name="profile" id="demo-profile" aria-describedby="profile-description">
            ${['professor', 'coordinator'].map(role => `
              <optgroup label="${role === 'professor' ? 'Docentes' : 'Coordenação'}">
                ${users.filter(user => user.role === role).map(user => `<option value="${user.id}">${h(user.name)} — ${roleLabel(user)}</option>`).join('')}
              </optgroup>`).join('')}
          </select></div>
          <p id="profile-description" class="profile-description">${firstProfile ? profileDescription(firstProfile) : ''}</p>
          <div class="field login-password" ${firstProfileNeedsPassword ? '' : 'hidden'}>
            <label for="demo-password">Senha de teste</label>
            <div class="login-password-input">
              <input id="demo-password" name="password" type="password" maxlength="80" autocomplete="current-password" ${firstProfileNeedsPassword ? 'required' : 'disabled'}>
              <button type="button" class="login-password-toggle" data-action="toggle-login-password"
                aria-label="Mostrar senha" aria-controls="demo-password" aria-pressed="false">${icon('eye')}</button>
            </div>
          </div>
          <button type="button" class="text-button login-recovery" data-action="login-recovery">Esqueceu a senha?</button>
          <div class="form-error" role="alert" hidden></div>
          <button class="button primary login-submit" type="submit">${icon('sign-in')} Entrar</button>
        </form>
        <button type="button" class="text-button institutional-access" data-action="institutional-access"${institutionalAvailable ? '' : ' hidden'}>Acesso restrito</button>`)}
  </main>`;
}
function header() {
  const coordinator = currentUser.role === 'coordinator';
  const receptionist = currentUser.role === 'receptionist';
  const unread = readNotifications(currentUser.id).filter(notice => !notice.readAt).length;
  const count = bookings.filter(b => (coordinator || receptionist || b.teacher === currentUser.id) && !pastBooking(b)).length;
  return `<header class="site-header calendar-header"><div class="header-inner">
    <a class="brand" href="#home">${brand()}</a>
    <nav class="main-nav${coordinator ? ' coordinator-nav' : ''}" aria-label="Navegação principal">
      <a href="#home" ${page === 'home' ? 'class="active" aria-current="page"' : ''}>${icon('calendar')}Agenda</a>
      <a href="#reservas" ${page === 'reservas' ? 'class="active" aria-current="page"' : ''}>
        ${icon('list')}${coordinator || receptionist ? 'Reservas' : 'Minhas reservas'}<span class="nav-count">(${count})</span>
      </a>
      ${coordinator ? `<a href="#administracao" ${page === 'administracao' ? 'class="active" aria-current="page"' : ''}>
        ${icon('admin')}<span>Administração</span></a>` : ''}
    </nav>
    <div class="header-actions">
      <button class="notification-button" type="button" data-action="notifications"
        aria-label="${unread ? `Notificações (${unread} novas)` : 'Notificações'}">
        ${icon('bell')}${unread ? `<span aria-hidden="true">${unread > 99 ? '99+' : unread}</span>` : ''}
      </button>
      <button class="profile-button" data-action="account" aria-label="Perfil de ${h(currentUser.name)}">
        ${avatar(currentUser, currentUser.photo)}
        <span class="profile-text"><strong>${h(currentUser.name)}</strong><small>${roleLabel(currentUser)}</small></span>
      </button>
    </div>
  </div></header>`;
}
const PERIODS = ['Manhã', 'Tarde', 'Noite'];

function weekStart(date) {
  return addDays(date, -((dateObject(date).getUTCDay() + 6) % 7));
}

function weekLabel(days) {
  const first = days[0];
  const last = days.at(-1);
  const month = date => formatDate(date, { month: 'short' }).replace('.', '');
  const start = month(first) === month(last) ? Number(first.slice(-2)) : dateShort(first);
  return `${start}–${dateShort(last)} ${last.slice(0, 4)}`;
}

function bookingView() {
  const dates = availableDates();
  const start = weekStart(selectedDate);
  const days = Array.from({ length: 5 }, (_, index) => addDays(start, index));
  const previous = dates.filter(day => day < start).at(-1);
  const next = dates.find(day => day > days.at(-1));
  const own = bookings.filter(booking => booking.teacher === currentUser.id &&
    labById(booking.lab) && !pastBooking(booking)).sort(sortBookings).slice(0, 3);
  const periods = period === 'Todos' ? PERIODS : [period];
  return `  <div class="calendar-layout">
    <aside class="calendar-sidebar">
      <section aria-labelledby="labs-heading">
        <h2 id="labs-heading">Laboratórios</h2>
        <div class="calendar-labs">${LABS.map(lab => `<button data-action="lab" data-lab="${lab.id}" aria-pressed="${labId === lab.id}" aria-label="${lab.name}">
          ${icon('lab')}<span class="desktop-lab">${lab.name}</span><span class="mobile-lab">Lab. ${lab.id}</span>
        </button>`).join('')}</div>
      </section>
      <section class="calendar-upcoming" aria-labelledby="upcoming-heading">
        <h2 id="upcoming-heading">Minhas reservas</h2>
        ${own.map(booking => `<button class="calendar-upcoming-item" data-action="booking-detail" data-id="${h(booking.id)}">
          <small>${dateShort(booking.date)} · ${bookingTimes(booking, agenda.slots).start}</small>
          <strong>${h(booking.subject || 'Reserva de laboratório')}</strong>
          <span>${labById(booking.lab).name}</span>
        </button>`).join('') || '<p>Nenhuma reserva agendada.</p>'}
      </section>
    </aside>
    <section class="calendar-main" aria-labelledby="calendar-heading">
      <div class="calendar-toolbar">
        <h1 id="calendar-heading">Agenda semanal</h1>
        <div class="calendar-week" aria-label="Selecionar semana">
          <button aria-label="Semana anterior" data-action="day" data-date="${previous ?? ''}" ${previous ? '' : 'disabled'}>‹</button>
          <strong>${weekLabel(days)}</strong>
          <button aria-label="Próxima semana" data-action="day" data-date="${next ?? ''}" ${next ? '' : 'disabled'}>›</button>
        </div>
        <div class="calendar-periods" aria-label="Filtrar por turno">${['Todos', ...PERIODS].map(value => `
          <button data-action="period" data-value="${value}" aria-pressed="${period === value}">${value}</button>`).join('')}
        </div>
      </div>
      <nav class="calendar-mobile-days" aria-label="Dias da semana">${days.map(date => calendarDay(date, dates)).join('')}</nav>
      <div class="calendar-grid">
        <table>
          <caption class="sr-only">${labById(labId).name} · ${weekLabel(days)}</caption>
          <colgroup><col class="calendar-time-col"><col span="5"></colgroup>
          <thead><tr><th scope="col">Horário</th>${days.map(date => `
            <th scope="col" ${date === selectedDate ? 'class="calendar-selected"' : ''}>${calendarDay(date, dates)}</th>`).join('')}</tr></thead>
          ${periods.map(turn => `<tbody>
            <tr class="calendar-turn calendar-turn-${PERIODS.indexOf(turn)}"><th scope="rowgroup" colspan="6"><span class="turn-heading-icon" aria-hidden="true">${PERIODS.indexOf(turn) === 0 ? '☀' : PERIODS.indexOf(turn) === 1 ? '☀' : '☾'}</span><span>${turn}</span></th></tr>
            ${agenda.slots.filter(slot => slot.period === turn).map(slot => `<tr>
              <th class="calendar-time" scope="row"><span>${slot.start}</span><span class="calendar-time-separator"> – </span><span>${slot.end}</span></th>
              ${days.map(date => calendarCell(date, slot, dates)).join('')}
            </tr>`).join('')}
          </tbody>`).join('')}
        </table>
      </div>
    </section>
  </div>`;
}

function calendarDay(date, dates) {
  return `<button data-action="day" data-date="${date}" aria-label="${dateLong(date)}" aria-pressed="${date === selectedDate}" ${dates.includes(date) ? '' : 'disabled'}>
    <span>${formatDate(date, { weekday: 'short' }).replace('.', '')}</span><strong>${date.slice(-2)}</strong>
    ${date === todayKey() ? '<small>Hoje</small>' : ''}
  </button>`;
}

function reservationActions(booking, canEdit, label) {
  const id = h(booking.id);
  const editLabel = canEdit ? 'Editar' : 'Detalhes';
  const accessibleLabel = canEdit ? 'Editar reserva' : 'Ver detalhes da reserva';
  return `<div class="reservation-actions">
    <button class="reservation-action" type="button" data-action="booking-detail" data-id="${id}"
      aria-label="${accessibleLabel} · ${h(label)}">${editLabel}</button>
    ${canEdit ? `<button class="reservation-action cancel-action" type="button" data-action="cancel-request" data-id="${id}"
      aria-label="Cancelar reserva · ${h(label)}">Cancelar</button>` : ''}
  </div>`;
}

function calendarTeacherIdentity(booking) {
  const teacher = (currentUser?.id === booking.teacher ? currentUser : getDemoUser(booking.teacher))
    ?? retiredUsers.find(user => user.id === booking.teacher)
    ?? { id: booking.teacher, name: professorName(booking.teacher) };
  const name = teacher.name || professorName(booking.teacher);
  const subject = booking.subject || 'Reserva de laboratório';
  return `<div class="rl-card-identity" title="${h(subject)} · ${h(name)}">
    <span class="rl-card-subject" title="${h(subject)}">${h(subject)}</span>
    <div class="rl-card-person">
      <span class="rl-card-avatar" aria-hidden="true">${avatar(teacher, teacher.photo)}</span>
      <strong class="rl-card-teacher" title="${h(name)}">${h(name)}</strong>
    </div>
  </div>`;
}

function calendarCell(date, slot, dates) {
  const booking = bookingAt(bookings, labId, date, slot.id);
  const past = booking ? pastBooking(booking) : isPast(date, slot.id);
  const closed = past || !dates.includes(date);
  const mine = booking?.teacher === currentUser.id;
  const coordinator = currentUser.role === 'coordinator';
  const selected = date === selectedDate;
  const receptionist = currentUser.role === 'receptionist';
  const canEdit = booking && !closed && !receptionist && (mine || coordinator);
  const status = past ? 'Encerrado' : closed ? 'Indisponível' : booking ? 'Reservado' : 'Livre';
  const dropTarget = coordinator && !closed
    ? ` data-drop-slot="${slot.id}" data-drop-lab="${labId}" data-drop-date="${date}"` : '';
  const dragSource = booking && dropTarget ? ` draggable="true" data-drag-booking="${h(booking.id)}"` : '';
  const label = `${dateLong(date)}, ${slot.start} a ${slot.end}`;
  const content = booking ? `<div class="calendar-block ${closed ? 'calendar-block-closed' : 'calendar-block-booked'}">
    <div class="calendar-block-info rl-card-info">
      ${calendarTeacherIdentity(booking)}
      <div class="rl-card-meta">
        <span class="rl-card-class" title="${h(booking.classGroup || 'Sem turma informada')}">${booking.classGroup ? `Turma ${h(booking.classGroup)}` : 'Sem turma'}</span>
        <small class="calendar-status">${status}</small>
      </div>
    </div>
    ${reservationActions(booking, canEdit, label)}
  </div>` : closed ? `<span class="calendar-closed">${status}</span>`
    : receptionist ? '<span class="calendar-free calendar-free-readonly">Livre</span>'
    : `
    <button class="calendar-free" type="button" data-action="reserve" data-lab="${labId}" data-date="${date}" data-slot="${slot.id}"
      aria-label="Reservar · ${h(label)}"><span>Livre</span><strong>+ Reservar</strong></button>`;
  return `<td class="calendar-cell${selected ? ' calendar-selected' : ''}${closed ? ' calendar-inactive' : ''}"${dropTarget}${dragSource}>${content}</td>`;
}

function sortBookings(a, b) { return (a.date + (bookingTimes(a, agenda.slots)?.start ?? '') + a.lab).localeCompare(b.date + (bookingTimes(b, agenda.slots)?.start ?? '') + b.lab); }
function reservationsView() {
  const coordinator = currentUser.role === 'coordinator';
  const receptionist = currentUser.role === 'receptionist';
  const upcoming = bookings.filter(b => labById(b.lab) && !pastBooking(b)
    && (coordinator || receptionist || b.teacher === currentUser.id));
  const dates = [...new Set([...availableDates(), ...upcoming.map(booking => booking.date)])].sort();
  const teacherFilter = coordinator && reservationScope === 'all';
  const teachersForFilter = users.filter(user => user.role === 'professor' || user.role === 'coordinator').sort((a,b) => a.name.localeCompare(b.name, 'pt-BR'));
  if (!teacherFilter || !teachersForFilter.some(user => user.id === reservationTeacher)) reservationTeacher = 'all';
  const filtersActive = reservationLab !== 'all' || reservationDate !== 'all' || (teacherFilter && reservationTeacher !== 'all');
  const list = upcoming.filter(b =>
    (receptionist || coordinator && reservationScope === 'all' || b.teacher === currentUser.id)
    && (reservationLab === 'all' || b.lab === reservationLab)
    && (reservationDate === 'all' || b.date === reservationDate)
    && (!teacherFilter || reservationTeacher === 'all' || b.teacher === reservationTeacher)).sort(sortBookings);
  const groups = new Map();
  for (const booking of list) {
    if (!groups.has(booking.date)) groups.set(booking.date, []);
    groups.get(booking.date).push(booking);
  }
  const emptyTitle = filtersActive ? 'Nenhuma reserva com esses filtros'
    : receptionist || coordinator && reservationScope === 'all' ? 'Nenhuma reserva agendada' : 'Você ainda não tem reservas';
  const today = todayKey();
  const tomorrow = addDays(today, 1);
  return `<section class="page-heading">
    <div><h1>${coordinator || receptionist ? 'Reservas do campus' : 'Minhas reservas'}</h1>
      <p>${coordinator || receptionist ? 'Consulte os horários agendados nos três laboratórios.' : 'Consulte, edite ou cancele suas reservas.'}</p></div>
    ${coordinator || receptionist ? '' : `<a class="button primary" href="#home">${icon('plus')}Nova reserva</a>`}
  </section>
  <section class="reservations-panel" aria-label="Reservas agendadas">
    <div class="reservations-toolbar">
      <div class="reservations-filters">
        ${coordinator ? `<div class="reservation-filter"><span>Exibir</span><div class="scope-filter" aria-label="Exibir reservas">
          <button data-action="scope" data-value="all" class="${reservationScope === 'all' ? 'active' : ''}" aria-pressed="${reservationScope === 'all'}">Todas</button>
          <button data-action="scope" data-value="mine" class="${reservationScope === 'mine' ? 'active' : ''}" aria-pressed="${reservationScope === 'mine'}">Minhas</button>
        </div></div>` : ''}
        <div class="reservation-filter"><label for="reservation-lab">Laboratório</label>
          <div class="select-wrap"><select id="reservation-lab">
            <option value="all">Todos</option>
            ${LABS.map(lab => `<option value="${lab.id}" ${reservationLab === lab.id ? 'selected' : ''}>${lab.name}</option>`).join('')}
          </select></div>
        </div>
        <div class="reservation-filter"><label for="reservation-date">Dia</label>
          <div class="select-wrap"><select id="reservation-date">
            <option value="all">Todos os dias</option>
            ${dates.map(date => `<option value="${date}" ${reservationDate === date ? 'selected' : ''}>${formatDate(date, { weekday: 'short', day: '2-digit', month: '2-digit' })}</option>`).join('')}
          </select></div>
        </div>
        ${coordinator ? `<div class="reservation-filter teacher-reservation-filter"><label for="reservation-teacher">Professor</label>
          <div class="select-wrap"><select id="reservation-teacher" ${teacherFilter ? '' : 'disabled'}>
            <option value="all">Todos os professores</option>
            ${teachersForFilter.map(user => `<option value="${h(user.id)}" ${reservationTeacher === user.id ? 'selected' : ''}>${h(user.name)}</option>`).join('')}
          </select></div></div>` : ''}
      </div>
      <p class="reservations-result" aria-live="polite"><strong>${list.length}</strong> ${list.length === 1 ? 'reserva' : 'reservas'}</p>
    </div>
    ${groups.size ? `<div class="reservation-groups">${[...groups].map(([date, items]) => `
      <section class="reservation-day" aria-labelledby="reservations-${date}">
        <header class="reservation-day-heading">
          ${icon('calendar')}
          <h2 id="reservations-${date}">${dateLong(date)}</h2>
          ${date === today || date === tomorrow ? `<span class="relative-date">${date === today ? 'Hoje' : 'Amanhã'}</span>` : ''}
        </header>
        <div class="reservations-list">${items.map(reservationRow).join('')}</div>
      </section>`).join('')}</div>` : `
      <div class="empty-state"><span class="state-icon">${icon('calendar')}</span><h3>${emptyTitle}</h3>
        ${filtersActive ? '<button class="button secondary" data-action="reset-reservation-filters">Limpar filtros</button>'
          : '<p>Consulte a agenda para encontrar um horário livre.</p><a class="button secondary" href="#home">Ver horários</a>'}
      </div>`}
  </section>`;
}
function reservationRow(booking) {
  const slot = bookingTimes(booking, agenda.slots);
  const lab = labById(booking.lab);
  if (!slot || !lab) return '';
  return `<article class="reservation-row">
    <div class="reservation-time">${icon('clock')}<strong>${slot.start} – ${slot.end}</strong></div>
    <div class="reservation-info">
      <strong>${lab.name}</strong>
      ${currentUser.role !== 'professor' ? `<span>${h(professorName(booking.teacher))}</span>` : ''}
      ${booking.subject ? `<span class="reservation-subject">${h(booking.subject)}</span>` : ''}
      ${booking.classGroup ? `<span>${h(booking.classGroup)}</span>` : ''}
    </div>
    ${statusPill('Confirmada', 'confirmed')}
    ${reservationActions(booking, true, `${lab.name}, ${dateLong(booking.date)}, ${slot.start} a ${slot.end}`)}
  </article>`;
}

const APPEARANCE_THEMES = [
  {
    "id": "institutional",
    "label": "Verde institucional",
    "colors": [
      "#216245",
      "#e6f2e8",
      "#f3f6f2"
    ]
  },
  {
    "id": "ocean",
    "label": "Azul oceano",
    "colors": [
      "#255e91",
      "#e6eff8",
      "#f2f6fa"
    ]
  },
  {
    "id": "petrol",
    "label": "Petróleo",
    "colors": [
      "#21676b",
      "#e0f1ef",
      "#f0f6f5"
    ]
  },
  {
    "id": "plum",
    "label": "Violeta",
    "colors": [
      "#66508e",
      "#eee9f7",
      "#f6f3fa"
    ]
  },
  {
    "id": "wine",
    "label": "Vinho",
    "colors": [
      "#873e59",
      "#f7e8ee",
      "#faf3f6"
    ]
  },
  {
    "id": "sand",
    "label": "Terracota",
    "colors": [
      "#925334",
      "#f6e9df",
      "#faf5ef"
    ]
  }
];
const DEFAULT_THEME = 'ocean';
const themeMemory = new Map();
const validTheme = value => APPEARANCE_THEMES.some(theme => theme.id === value) ? value : DEFAULT_THEME;
const themeStorageKey = id => 'reservalab:appearance:v1:' + id;
function readTheme(user) {
  if (!user) return DEFAULT_THEME;
  if (themeMemory.has(user.id)) return themeMemory.get(user.id);
  try { return validTheme(localStorage.getItem(themeStorageKey(user.id))); }
  catch { return DEFAULT_THEME; }
}
function applyAppearance(user) {
  document.documentElement.dataset.appearance = readTheme(user);
  requestAnimationFrame(() => {
    const header = document.querySelector('.site-header');
    if (header) {
      const color = getComputedStyle(header).backgroundColor;
      if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') document.documentElement.style.setProperty('--campus-footer-bg', color);
    }
  });
}
function appearancePicker(user) {
  const selected = readTheme(user);
  return `<section class="appearance-panel" aria-labelledby="appearance-title">
    <h3 id="appearance-title">Personalizar aparência</h3>
    <p>Escolha uma combinação de cores. A mudança é imediata e só vale para seu perfil.</p>
    <div class="appearance-options" role="group" aria-label="Temas de cores">
      ${APPEARANCE_THEMES.map(theme => `<button type="button" class="appearance-option" data-action="appearance" data-theme="${theme.id}" aria-pressed="${theme.id === selected}">
        <span class="appearance-swatches" aria-hidden="true">${theme.colors.map(color => `<span style="background:${color}"></span>`).join('')}</span>
        <span>${theme.label}</span><span class="appearance-selected" aria-hidden="true">${icon('check')}</span>
      </button>`).join('')}
    </div><p class="appearance-feedback" role="status" aria-live="polite"></p>
  </section>`;
}
function selectAppearance(button) {
  if (!currentUser || !APPEARANCE_THEMES.some(theme => theme.id === button.dataset.theme)) return;
  const selected = button.dataset.theme;
  themeMemory.set(currentUser.id, selected);
  let saved = true;
  try { localStorage.setItem(themeStorageKey(currentUser.id), selected); }
  catch { saved = false; }
  applyAppearance(currentUser);
  const panel = button.closest('.appearance-panel');
  panel?.querySelectorAll('[data-theme]').forEach(option => option.setAttribute('aria-pressed', String(option.dataset.theme === selected)));
  const feedback = panel?.querySelector('.appearance-feedback');
  if (feedback) feedback.textContent = saved ? 'Tema aplicado.' : 'Tema aplicado nesta sessão. O navegador não permitiu salvar.';
}

function render() {
  applyAppearance(currentUser);
  if (draggedBooking) endBookingDrag();
  if (!availableDates().includes(selectedDate)) selectedDate = defaultDate();
  if (reservationDate !== 'all' && !availableDates().includes(reservationDate) && !bookings.some(b => b.date === reservationDate && !pastBooking(b))) reservationDate = 'all';
  if (!currentUser) { if (!institutionalAgenda) loginView(); return; }
  if (page === 'administracao' && currentUser.role !== 'coordinator') page = 'home';
  app.innerHTML = `${header()}<main class="main-content" id="main">${page === 'reservas' ? reservationsView() : page === 'administracao' ? administrationView() : bookingView()}</main><footer class="app-footer campus-page-footer"><span>IFCE - Campus Boa Viagem</span></footer>`;
}
function bookingSummary(booking) {
  const slot = bookingTimes(booking, agenda.slots);
  return `<div class="booking-summary">${icon('calendar')}<div>
    <strong>${labById(booking.lab)?.name ?? 'Laboratório'}</strong>
    <span>${dateLong(booking.date)}</span><strong>${slot?.start ?? ''} – ${slot?.end ?? ''}</strong>
  </div></div>`;
}
function selectField(name, label, options) {
  return `<div class="field"><label for="booking-${name}">${label}</label><div class="select-wrap"><select name="${name}" id="booking-${name}">${options}</select></div></div>`;
}
function openBooking(lab, date, slot, { id = null, moving = null, readOnly = false } = {}) {
  if (currentUser.role === 'receptionist') {
    if (!id) return;
    readOnly = true;
  }
  bookings = readBookings();
  agenda = readSettings();
  const existing = id ? bookings.find(b => b.id === id) : null;
  if (!id && (bookingAt(bookings, lab, date, slot) || isPast(date, slot) || !availableDates().includes(date))) {
    render();
    toast('O horário selecionado deixou de estar disponível. Confira a agenda.', true);
    return;
  }
  if (id && !existing) { render(); toast('Esta reserva mudou. Confira a agenda.', true); return; }
  if (moving && (existing.updatedAt !== moving.updatedAt || pastBooking(existing)
      || isPast(date, slot) || !availableDates().includes(date))) {
    render();
    toast('A reserva ou o horário mudou. Confira a agenda e tente novamente.', true);
    return;
  }
  if (existing && !moving) { lab = existing.lab; date = existing.date; slot = existing.slot; }
  const coordinator = currentUser.role === 'coordinator';
  const past = existing && !moving ? pastBooking(existing) : isPast(date, slot);
  const mine = existing?.teacher === currentUser.id;
  const editable = !readOnly && !past && (coordinator || !existing || mine);
  const canChoosePlacement = editable && coordinator && Boolean(moving);
  const canChooseTeacher = editable && coordinator && Boolean(existing);
  const canPickTeacher = editable && coordinator && !existing;
  const teacher = existing?.teacher ?? currentUser.id;
  const context = {
    id: existing?.id ?? null, lab, date, slot, teacher, originalTeacher: existing?.teacher ?? null,
    canChoosePlacement, canChooseTeacher, canPickTeacher, assign: false, choosingTeacher: false, moving: Boolean(moving), updatedAt: existing?.updatedAt ?? null,
  };
  const placementFields = canChoosePlacement ? `
    ${selectField('lab', 'Laboratório', LABS.map(item => `<option value="${item.id}" ${item.id === lab ? 'selected' : ''}>${item.name}</option>`).join(''))}
    ${selectField('date', 'Dia', availableDates().map(item => `<option value="${item}" ${item === date ? 'selected' : ''}>${formatDate(item, { weekday: 'short', day: '2-digit', month: '2-digit' })}</option>`).join(''))}
    ${selectField('slot', 'Horário', agenda.slots.map(item => `<option value="${item.id}" ${item.id === slot ? 'selected' : ''}>${item.start} – ${item.end}</option>`).join(''))}` : '';
  const teacherField = canChooseTeacher
    ? selectField('teacher', 'Professor(a)', users.filter(item => item.role === 'professor' || item.id === teacher)
        .map(item => `<option value="${h(item.id)}" ${item.id === teacher ? 'selected' : ''}>${h(item.name)}</option>`).join(''))
    : `<p class="professor-line">Professor(a): <strong data-selected-teacher>${h(professorName(teacher))}</strong></p>`;
  const fields = canChoosePlacement ? `<div class="form-grid">${placementFields}${teacherField}</div>` : teacherField;
  const teacherPicker = canPickTeacher ? bookingTeacherPicker(teacher) : '';
  const recurringFields = canPickTeacher ? `<div class="weekly-fields" hidden>
    <label class="checkbox-label"><input type="checkbox" name="weekly" id="booking-weekly" disabled> Repetir toda semana</label>
    <div class="field" id="weekly-end" hidden><label for="booking-repeat-until">Data final das aulas</label>
      <input type="date" name="repeatUntil" id="booking-repeat-until" max="${addDays(todayKey(), 366)}" disabled>
    </div>
  </div>` : '';
  const title = moving ? 'Mover reserva' : existing ? editable ? 'Editar reserva' : 'Detalhes da reserva' : 'Confirmar reserva';
  const editor = existing?.updatedBy ? `<p class="last-update">Última alteração por ${h(professorName(existing.updatedBy))}</p>` : '';
  showModal(`${closeButton()}<h2 id="modal-title">${title}</h2><p class="modal-subtitle">${editable ? existing ? 'Atualize os dados da reserva.' : 'Confira o dia e o horário antes de reservar.' : 'Informações do horário reservado.'}</p>${bookingSummary(!moving && existing ? existing : { lab, date, slot })}${editable ? `<form id="booking-form"><div class="form-error" role="alert" hidden></div>${fields}${teacherPicker}${recurringFields}<div class="booking-lessons">${bookingLessonFields(teacher, existing)}</div><div class="field"><label for="booking-student">Aluno responsável <span>(opcional)</span></label><input name="student" id="booking-student" maxlength="90" value="${h(existing?.student ?? '')}"></div>${coordinator ? justificationField() : ''}<div id="conflict-warning"></div><div class="modal-actions"><button type="button" class="button secondary" data-action="close">Voltar</button><button class="button primary" type="submit">${existing ? 'Salvar alterações' : 'Reservar horário'}</button></div></form>` : `<div class="detail-teacher"><div><small>Professor(a) responsável</small><strong>${h(professorName(existing?.teacher))}</strong>${existing?.subject ? `<span>${h(existing.subject)}</span>` : ''}${existing?.classGroup ? `<span>Turma: ${h(existing.classGroup)}</span>` : ''}${existing?.student ? `<span>Aluno responsável: ${h(existing.student)}</span>` : ''}</div></div><p class="read-only-note">${past ? 'Este horário já começou. Disponível apenas para consulta.' : readOnly ? 'Escolha um horário livre na agenda para atribuir uma reserva.' : 'Para ajustar esta reserva, procure a coordenação do laboratório.'}</p><button class="button secondary full-width" data-action="close">Fechar</button>`}${editor}`, canChoosePlacement);
  bookingContext = context;
  if (editable) updateConflict();
}
function classOptions(teacherId, subject, classGroup = '') {
  const classes = getDemoUser(teacherId)?.teaching.filter(link => link.subject === subject).map(link => link.classGroup) ?? [];
  if (classGroup && !classes.includes(classGroup)) classes.push(classGroup);
  return '<option value="">Selecione a turma</option>' + classes.map(name =>
    `<option value="${h(name)}" ${name === classGroup ? 'selected' : ''}>${h(name)}</option>`).join('');
}

function bookingLessonFields(teacherId, booking = null) {
  const { subject = '', classGroup = '' } = booking ?? {};
  const links = getDemoUser(teacherId)?.teaching ?? [];
  if (!links.length) {
    return `<div class="field"><label for="booking-subject">Disciplina <span>(opcional)</span></label>
        <input name="subject" id="booking-subject" maxlength="90" value="${h(subject)}"></div>
      <div class="field"><label for="booking-classGroup">Turma <span>(opcional)</span></label>
        <input name="classGroup" id="booking-classGroup" maxlength="80" value="${h(classGroup)}"></div>`;
  }
  const subjects = [...new Set(links.map(link => link.subject))];
  if (subject && !subjects.includes(subject)) subjects.push(subject);
  return `${selectField('subject', 'Disciplina', '<option value="">Selecione a disciplina</option>' +
    subjects.map(name => `<option value="${h(name)}" ${name === subject ? 'selected' : ''}>${h(name)}</option>`).join(''))}
    ${selectField('classGroup', 'Turma', classOptions(teacherId, subject, classGroup))}`;
}

function refreshBookingLessons(teacherId) {
  const group = modal.querySelector('.booking-lessons');
  if (!group) return;
  const subject = group.querySelector('#booking-subject')?.value ?? '';
  const classGroup = group.querySelector('#booking-classGroup')?.value ?? '';
  const links = getDemoUser(teacherId)?.teaching ?? [];
  const canKeepSubject = !links.length || links.some(link => link.subject === subject);
  const canKeepClass = !links.length || links.some(link => link.subject === subject && link.classGroup === classGroup);
  group.innerHTML = bookingLessonFields(teacherId, { subject: canKeepSubject ? subject : '', classGroup: canKeepClass ? classGroup : '' });
}

function bookingTeacherPicker(teacher) {
  const choices = users.filter(user => user.role === 'professor' && user.id !== currentUser.id)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return `<div class="booking-teacher-picker" role="group" aria-label="Para quem é a reserva?">
    <p class="professor-line">Para quem é a reserva?</p>
    <div class="booking-teachers">
      <button type="button" class="booking-teacher-option" data-action="pick-booking-teacher"
        data-teacher="${h(currentUser.id)}" aria-pressed="${teacher === currentUser.id}">Para mim</button>
      <button type="button" class="booking-teacher-option" data-action="toggle-booking-teachers"
        aria-controls="booking-teachers" aria-expanded="false" aria-pressed="${teacher !== currentUser.id}">Para outro professor</button>
    </div>
    <div class="booking-teachers" id="booking-teachers" role="group" aria-label="Professores" hidden>
      ${choices.map(user => `<button class="booking-teacher-option" type="button" data-action="pick-booking-teacher"
        data-teacher="${h(user.id)}" aria-pressed="${teacher === user.id}">${h(user.name)}</button>`).join('') || '<p>Nenhum professor cadastrado.</p>'}
    </div>
  </div>`;
}

function justificationField(label = 'Justificativa da alteração', initiallyRequired = false) {
  return `<div class="field justification-field" ${initiallyRequired ? '' : 'hidden'}>
    <label for="booking-justification">${label} <span>(obrigatória)</span></label>
    <textarea name="justification" id="booking-justification" rows="3" maxlength="500"
      ${initiallyRequired ? 'required' : 'disabled'} placeholder="Digite o motivo da mudança"></textarea>
  </div>`;
}

function bookingFormData(form) {
  const input = Object.fromEntries(new FormData(form));
  const { lab, date, slot, teacher, canChoosePlacement, canChooseTeacher } = bookingContext;
  if (!canChoosePlacement) Object.assign(input, { lab, date, slot });
  if (!canChooseTeacher) input.teacher = teacher;
  input.classGroup ??= '';
  return input;
}

function updateConflict() {
  const form = document.querySelector('#booking-form');
  if (!form || !bookingContext) return;
  const data = bookingFormData(form);
  const fresh = readBookings();
  const end = form.querySelector('#booking-repeat-until');
  if (end) {
    end.closest('#weekly-end').hidden = !data.weekly;
    end.disabled = !data.weekly;
    end.required = Boolean(data.weekly);
    end.min = data.date;
  }
  const conflict = bookingAt(fresh.filter(b => b.id !== bookingContext.id), data.lab, data.date, data.slot);
  const teacherConflict = findTeacherConflict(fresh, data, bookingContext.id);
  const warning = document.querySelector('#conflict-warning');
  const canChoose = bookingContext.canChoosePlacement && !data.weekly;
  const canChangeTeacher = bookingContext.canChooseTeacher || bookingContext.canPickTeacher;
  const justification = form.querySelector('#booking-justification');
  if (justification) {
    const changingTeacher = bookingContext.originalTeacher !== null && data.teacher !== bookingContext.originalTeacher;
    const required = changingTeacher || Boolean(conflict && canChoose);
    justification.closest('.justification-field').hidden = !required;
    justification.disabled = !required;
    justification.required = required;
  }
  let message = '';
  if (teacherConflict) {
    message = `<div class="conflict-box"><div><strong>O professor já tem uma aula neste horário.</strong><p>${h(professorName(data.teacher))} · ${labById(teacherConflict.lab).name}. ${canChoose ? 'Escolha outro horário ou professor.' : canChangeTeacher ? 'Escolha outro professor.' : 'Escolha outro horário.'}</p></div></div>`;
  } else if (conflict) {
    message = `<div class="conflict-box"><div><strong>Horário reservado por ${h(professorName(conflict.teacher))}.</strong><p>${canChoose ? 'Ao confirmar, a reserva atual será substituída.' : 'Este horário está ocupado. Confira a agenda.'}</p>${canChoose ? `<label class="checkbox-label"><input type="checkbox" id="replace-consent" data-conflict="${h(conflict.id)}">Confirmo a substituição desta reserva</label>` : ''}</div></div>`;
  }
  warning.innerHTML = message;
  form.querySelector('button[type="submit"]').disabled = Boolean(bookingContext.choosingTeacher || teacherConflict || conflict && !canChoose);
  const summary = modal.querySelector('.booking-summary');
  if (summary && /^\d{4}-\d{2}-\d{2}$/.test(data.date)) summary.outerHTML = bookingSummary(data);
}
function showCancel(id) {
  const booking = readBookings().find(b => b.id === id);
  if (!booking) { closeModal(); render(); toast('A reserva já foi removida.', true); return; }
  showModal(`${closeButton()}
    <h2 id="modal-title">Cancelar esta reserva?</h2>
    <p class="modal-subtitle">O horário voltará a ficar livre.</p>
    ${bookingSummary(booking)}
    ${currentUser.role === 'coordinator' && currentUser.id !== booking.teacher ? justificationField('Justificativa do cancelamento', true) : ''}
    <div class="form-error" role="alert" hidden></div>
    <div class="modal-actions">
      <button class="button secondary" type="button" data-action="close" autofocus>Manter reserva</button>
      <button class="button danger" type="button" data-action="cancel-confirm" data-id="${h(id)}"
        data-updated-at="${h(booking.updatedAt ?? '')}">Cancelar reserva</button>
    </div>`);
}

function refreshAfterBooking(focusSelector = null) {
  const { scrollX, scrollY } = window;
  closeModal();
  render();
  if (focusSelector) {
    [...app.querySelectorAll(focusSelector)].find(element => element.getClientRects().length)?.focus({ preventScroll: true });
  }
  window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
}

const noticeTitles = {
  'reassigned-away': 'Sua reserva foi atribuída a outro professor',
  'assigned': 'Você recebeu uma reserva de laboratório',
  'rescheduled': 'A coordenação mudou seu horário',
  'displaced': 'Sua reserva foi substituída pela coordenação',
  'canceled': 'A coordenação cancelou sua reserva',
  'series': 'Você recebeu uma reserva semanal',
};

function noticeSlot(placement) {
  const slot = bookingTimes(placement, agenda.slots);
  return `${labById(placement.lab)?.name ?? 'Laboratório'} · ${dateLong(placement.date)} · ${slot?.start ?? ''} – ${slot?.end ?? ''}`;
}

async function showNotifications() {
  const recipient = currentUser.id;
  const notices = readNotifications(recipient);
  if (institutionalAgenda) {
    try { await institutionalAgenda.perform({ type: 'read-notifications' }); }
    catch (error) { toast(error.message, true); }
  } else markNotificationsRead(recipient);
  render();
  const cards = notices.map(notice => `<li class="notice-item">
    <strong>${h(noticeTitles[notice.kind] ?? 'Alteração na reserva')}</strong>
    ${notice.previous ? `<span>Antes: ${h(noticeSlot(notice.previous))}</span>` : ''}
    <span>${notice.previous ? 'Agora: ' : ''}${h(noticeSlot(notice.placement))}</span>
    ${notice.count && notice.until ? `<span>${h(notice.count)} encontros até ${h(dateLong(notice.until))}</span>` : ''}
    ${notice.justification ? `<p><strong>Justificativa</strong><br>${h(notice.justification)}</p>` : ''}
  </li>`).join('');
  showModal(`${closeButton()}<h2 id="modal-title">Notificações</h2>
    ${cards ? `<ul class="notice-list">${cards}</ul>` : '<p class="modal-subtitle">Nenhuma notificação.</p>'}`);
}

function menuTile({ iconName, title, description, action }) {
  return `<button class="menu-tile" type="button" data-action="${action}">
    <span class="menu-tile-icon">${icon(iconName)}</span>
    <span class="menu-tile-copy"><strong>${title}</strong><small>${description}</small></span>
  </button>`;
}

function administrationView() {
  const teachers = users.filter(user => user.role === 'professor');
  const linked = teachers.filter(user => user.teaching.length).length;
  const tasks = [
    { iconName: 'people', title: 'Professores', description: 'Cadastro, acesso e permissões', action: 'demo-teachers' },
    { iconName: 'book', title: 'Disciplinas e turmas', description: `Vínculos de ensino · ${linked} de ${teachers.length} docentes`, action: 'teaching-teachers' },
    { iconName: 'clock', title: 'Horários e semanas', description: 'Configurar a disponibilidade da agenda', action: 'agenda-settings' },
  ];
  return `<section class="admin-panel" aria-labelledby="admin-heading">
    <div class="admin-heading"><h1 id="admin-heading">Administração</h1><p>Organize as reservas e os perfis do campus.</p></div>
    <div class="admin-tiles">${tasks.map(menuTile).join('')}</div>
  </section>`;
}

function profileBack() {
  return '<div class="modal-actions"><button type="button" class="button secondary" data-action="account">Voltar ao perfil</button></div>';
}

function accountModal() {
  const items = [
    { iconName: 'user', title: 'Dados pessoais', description: 'Nome e foto', action: 'account-identity' },
    { iconName: 'palette', title: 'Aparência', description: 'Cores do seu perfil', action: 'account-theme' },
    { iconName: 'lock', title: institutionalAgenda || currentUser.passwordRequired ? 'Alterar senha' : 'Definir senha',
      description: institutionalAgenda ? 'Senha da sua conta' : 'Acesso de demonstração', action: 'account-password' },
  ];
  showModal(`${closeButton()}<h2 id="modal-title">Meu perfil</h2>
    <div class="account-detail">
      ${avatar(currentUser, currentUser.photo, true)}
      <div><strong>${h(currentUser.name)}</strong><span>${roleLabel(currentUser)}</span></div>
    </div>
    <div class="profile-menu">${items.map(menuTile).join('')}</div>
    <div class="modal-actions"><button class="button secondary" data-action="logout">${institutionalAgenda ? 'Sair' : 'Trocar perfil'}</button></div>`);
}

function showPersonalInformation() {
  const ownerId = currentUser.id;
  showModal(`${closeButton()}<h2 id="modal-title">Dados pessoais</h2>
    <div class="account-detail"><div data-profile-avatar>${avatar(currentUser, currentUser.photo, true)}</div></div>
    <section class="profile-photo" id="profile-editor" aria-label="Nome e foto"></section>
    ${profileBack()}`);
  disposeProfile = mountProfileEditor(modal.querySelector('#profile-editor'), currentUser, async changes => {
    const fields = Object.hasOwn(changes, 'photo')
      ? { photo: changes.photo ? await photoDataUrl(changes.photo) : '' }
      : { name: changes.name };
    let profile;
    if (institutionalAgenda) {
      await institutionalAgenda.perform({ type: 'profile', changes: fields });
      profile = listProfiles().find(user => user.id === ownerId);
    } else profile = updateDemoProfile(ownerId, fields);
    if (currentUser?.id === ownerId) {
      refreshUsers();
      const avatarContainer = modal.querySelector('[data-profile-avatar]');
      if (avatarContainer) avatarContainer.innerHTML = avatar(currentUser, currentUser.photo, true);
      render();
    }
    return profile;
  }, { showHeading: false });
}

function showPersonalTheme() {
  showModal(`${closeButton()}<h2 id="modal-title">Aparência</h2>${appearancePicker(currentUser)}${profileBack()}`);
}

function showPersonalPassword() {
  const protectedProfile = institutionalAgenda || currentUser.passwordRequired;
  showModal(`${closeButton()}<h2 id="modal-title">${protectedProfile ? 'Alterar senha' : 'Definir senha'}</h2>
    <form id="personal-password-form" class="management-form">
      ${institutionalAgenda ? '' : '<p class="field-help">Use apenas uma senha de teste nesta demonstração.</p>'}
      ${protectedProfile ? `<div class="field"><label for="current-profile-password">Senha atual</label>
        <input id="current-profile-password" name="current" type="password" required maxlength="80" autocomplete="current-password"></div>` : ''}
      <div class="field"><label for="new-profile-password">${institutionalAgenda ? 'Nova senha' : 'Nova senha de teste'}</label>
        <input id="new-profile-password" name="password" type="password" required minlength="8" maxlength="80" autocomplete="new-password"></div>
      <div class="field"><label for="confirm-profile-password">Confirmar nova senha</label>
        <input id="confirm-profile-password" name="confirm" type="password" required minlength="8" maxlength="80" autocomplete="new-password"></div>
      <div class="form-error" role="alert" hidden></div>
      <div class="modal-actions"><button type="button" class="button secondary" data-action="account">Voltar</button>
        <button type="submit" class="button primary">Salvar senha</button></div>
    </form>`);
}

let teachingRowSequence = 0;

function teachingRow({ subject = '', classGroup = '' } = {}) {
  const id = ++teachingRowSequence;
  return `<div class="teaching-row">
    <div class="field"><label for="teaching-subject-${id}">Disciplina</label><input id="teaching-subject-${id}" name="subject" maxlength="90" value="${h(subject)}"></div>
    <div class="field"><label for="teaching-class-${id}">Turma</label><input id="teaching-class-${id}" name="classGroup" maxlength="80" value="${h(classGroup)}"></div>
    <button type="button" class="button quiet" data-action="remove-teaching-row" aria-label="Remover vínculo ${id}">${icon('close')}</button>
  </div>`;
}

function showTeachingTeachers() {
  if (currentUser?.role !== 'coordinator') return;
  const teachers = users.filter(user => user.role === 'professor').sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  showModal(`${closeButton()}<h2 id="modal-title">Disciplinas e turmas</h2>
    ${teachers.length ? `<div class="booking-teachers assignment-teacher-list" role="group" aria-label="Docentes">
      ${teachers.map(user => `<button type="button" class="booking-teacher-option" data-action="edit-teaching" data-id="${h(user.id)}">
        ${h(user.name)} <span class="teaching-count">${user.teaching.length} ${user.teaching.length === 1 ? 'vínculo' : 'vínculos'}</span>
      </button>`).join('')}
    </div>` : '<p class="modal-subtitle">Nenhum professor cadastrado.</p>'}`);
}

function showTeachingEditor(id, returnDraft = null) {
  if (currentUser?.role !== 'coordinator') return;
  const teacher = getDemoUser(id);
  if (teacher?.role !== 'professor') return;
  showModal(`${closeButton()}<h2 id="modal-title">Disciplinas e turmas</h2>
    <p class="modal-subtitle">${h(teacher.name)}</p>
    <form id="teaching-form" class="management-form" data-id="${h(id)}">
      <div class="teaching-rows">${(teacher.teaching.length ? teacher.teaching : [{}]).map(teachingRow).join('')}</div>
      <button type="button" class="button secondary" data-action="add-teaching-row">${icon('plus')}Adicionar vínculo</button>
      <div class="form-error" role="alert" hidden></div>
      <div class="modal-actions"><button type="button" class="button secondary" data-action="${returnDraft ? 'back-teacher-editor' : 'teaching-teachers'}">Voltar</button>
        <button type="submit" class="button primary">Salvar vínculos</button></div>
    </form>`);
  // Rascunho somente na memoria do formulario atual; nunca persistir senha.
  modal.querySelector('#teaching-form').returnTeacherDraft = returnDraft;
}
function showDemoTeachers() {
  if (currentUser?.role !== 'coordinator') return;
  const teachers = users.filter(user => user.role === 'professor' || !institutionalAgenda && !user.lab).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  showModal(`${closeButton()}<h2 id="modal-title">Gerenciar professores</h2>
    <form id="demo-teacher-form" class="management-form">
      <h3>Adicionar professor</h3>
      <div class="field"><label for="new-demo-teacher">Nome completo</label>
        <input name="name" id="new-demo-teacher" required minlength="2" maxlength="80" autocomplete="off">
      </div>
      ${institutionalAgenda ? '<div class="field"><label for="teacher-email">E-mail</label><input id="teacher-email" name="email" type="email" required autocomplete="off"></div>' : ''}
      <div class="field"><label for="new-demo-password">${institutionalAgenda ? 'Senha inicial' : 'Senha de teste'}</label>
        <input name="password" id="new-demo-password" type="password" required minlength="8" maxlength="80" autocomplete="new-password">
        ${institutionalAgenda ? '' : '<p class="field-help">O professor seleciona o nome e informa essa senha. Use apenas senhas fictícias na demonstração.</p>'}
      </div>
      <div class="form-error" role="alert" hidden></div>
      <button type="submit" class="button primary">Adicionar professor</button>
    </form>
    <section class="teacher-directory" aria-label="Perfis administrados">
      <h3>Perfis cadastrados</h3>
      <ul>${teachers.map(teacher => `<li>${avatar(teacher)}<div class="teacher-label"><strong>${h(teacher.name)}</strong><small>${roleLabel(teacher)}</small></div>
        <button class="button small secondary" type="button" data-action="edit-teacher" data-id="${h(teacher.id)}" aria-label="Editar perfil de ${h(teacher.name)}">Editar</button></li>`).join('')}</ul>
    </section>
    <div class="modal-actions"><button class="button secondary" data-action="close">Fechar</button></div>`);
}

function showTeacherEditor(id, draft = null) {
  if (currentUser?.role !== 'coordinator') return;
  const teacher = getDemoUser(id);
  if (!teacher || teacher.lab || institutionalAgenda && teacher.role !== 'professor') return;
  showModal(`${closeButton()}<h2 id="modal-title">Editar professor</h2>
    <form id="manage-teacher-form" class="management-form" data-id="${h(id)}">
      <div class="field"><label for="managed-name">Nome completo</label>
        <input name="name" id="managed-name" required maxlength="80" value="${h(teacher.name)}"></div>
      <div class="field"><label for="managed-password">${institutionalAgenda ? 'Nova senha' : 'Nova senha de teste'} <span>(opcional)</span></label>
        <input name="password" id="managed-password" type="password" minlength="8" maxlength="80" autocomplete="new-password"></div>
      ${teacher.role === 'professor' ? `<label class="checkbox-label"><input type="checkbox" name="promote"> Tornar coordenador</label>
        <section class="teacher-linked-panel" aria-label="Disciplinas e turmas vinculadas">
          <h3>Disciplinas e turmas vinculadas</h3>
          ${(teacher.teaching || []).length ? `<ul class="teacher-linked-list">${teacher.teaching.map(row => `<li><strong>${h(row.subject)}</strong><span>Turma: ${h(row.classGroup)}</span></li>`).join('')}</ul>` : '<p>Nenhum vínculo cadastrado.</p>'}
          <button class="button secondary" type="button" data-action="edit-teaching" data-id="${h(id)}">Editar vínculos</button>
        </section>` : ''}
      <div class="form-error" role="alert" hidden></div>
      <div class="modal-actions">
        <button class="button secondary" type="button" data-action="demo-teachers">Voltar</button>
        <button class="button primary" type="submit">Salvar alterações</button>
      </div>
    </form>
    ${teacher.role === 'professor' ? `<button class="text-button remove-photo" type="button" data-action="remove-teacher" data-id="${h(id)}">Remover acesso</button>` : ''}`);
  if (draft) {
    const form = modal.querySelector('#manage-teacher-form');
    form.elements.namedItem('name').value = draft.name;
    form.elements.namedItem('password').value = draft.password;
    const promote = form.elements.namedItem('promote');
    if (promote) promote.checked = draft.promote;
  }
}

function showTeacherRemoval(id) {
  const teacher = getDemoUser(id);
  if (currentUser?.role !== 'coordinator' || teacher?.role !== 'professor') return;
  showModal(`${closeButton()}<h2 id="modal-title">Remover acesso?</h2>
    <p class="modal-subtitle">${h(teacher.name)} deixa de entrar. As reservas continuam registradas e podem ser transferidas pela coordenação.</p>
    <form id="remove-teacher-form" data-id="${h(id)}">
      <div class="form-error" role="alert" hidden></div>
      <div class="modal-actions">
        <button class="button secondary" type="button" data-action="edit-teacher" data-id="${h(id)}">Voltar</button>
        <button class="button danger" type="submit">Remover acesso</button>
      </div>
    </form>`);
}

function showAgendaSettings() {
  if (currentUser?.role !== 'coordinator') return;
  agenda = readSettings();
  showModal(`${closeButton()}<h2 id="modal-title">Horários e semanas</h2>
    <form id="agenda-settings-form" class="management-form">
      <div class="field"><label for="agenda-weeks">Semanas liberadas para professores</label>
        <input type="number" name="weeks" id="agenda-weeks" min="1" max="52" step="1" required value="${agenda.weeks ?? 2}">
        <p class="field-help">A agenda exibe apenas dias úteis do período liberado.</p>
      </div>
      <fieldset class="schedule-editor">
        <legend>Horários de reserva</legend>
        ${agenda.slots.map(slot => `<div class="schedule-editor-line" data-slot="${slot.id}">
          <div class="field"><label for="start-${slot.id}">Início</label><input type="time" id="start-${slot.id}" name="start-${slot.id}" value="${slot.start}" required></div>
          <div class="field"><label for="end-${slot.id}">Fim</label><input type="time" id="end-${slot.id}" name="end-${slot.id}" value="${slot.end}" required></div>
        </div>`).join('')}
      </fieldset>
      <p class="field-help">Reservas futuras afetadas recebem um aviso no sino com o horário anterior e o novo.</p>
      <div class="form-error" role="alert" hidden></div>
      <div class="modal-actions"><button type="button" class="button secondary" data-action="close">Voltar</button>
        <button type="submit" class="button primary">Salvar agenda</button></div>
    </form>`, true);
}
function showDemoInfo() {
  showModal(`${closeButton()}<h2 id="modal-title">Sobre a demonstração</h2>
    <p class="modal-subtitle">Os nomes, horários e reservas são fictícios.</p>
    <div class="demo-info-list">
      <p>Professores podem reservar, editar e cancelar as próprias reservas. A coordenação gerencia os três laboratórios.</p>
      <p>A agenda mostra os dias úteis do período liberado pela coordenação.</p>
      <p>As reservas e os perfis da apresentação ficam neste navegador.</p>
    </div><button class="button primary full-width" data-action="close">Fechar</button>`);
}

function highlightDropSlot(slot) {
  if (slot === highlightedSlot) return;
  highlightedSlot?.classList.remove('drop-target');
  highlightedSlot = slot;
  highlightedSlot?.classList.add('drop-target');
}

function endBookingDrag() {
  draggedBooking = null;
  highlightDropSlot(null);
}

app.addEventListener('dragstart', event => {
  const row = event.target.closest('[data-drag-booking]');
  if (!row || currentUser?.role !== 'coordinator') return;
  const booking = bookings.find(item => item.id === row.dataset.dragBooking);
  if (!booking || pastBooking(booking)) {
    event.preventDefault();
    return;
  }
  draggedBooking = booking;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', booking.id);
});

app.addEventListener('dragover', event => {
  if (!draggedBooking) return;
  const row = event.target.closest('[data-drop-slot]');
  const target = row && row.dataset.dragBooking !== draggedBooking.id ? row : null;
  highlightDropSlot(target);
  if (!target) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
});

app.addEventListener('dragleave', event => {
  if (highlightedSlot?.contains(event.target) && !highlightedSlot.contains(event.relatedTarget)) {
    highlightDropSlot(null);
  }
});

app.addEventListener('drop', event => {
  const row = event.target.closest('[data-drop-slot]');
  const source = draggedBooking;
  if (!source || !row || row.dataset.dragBooking === source.id || currentUser?.role !== 'coordinator') return;
  event.preventDefault();
  endBookingDrag();
  const { dropLab, dropDate, dropSlot } = row.dataset;
  openBooking(dropLab, dropDate, dropSlot, { id: source.id, moving: source });
});

app.addEventListener('dragend', endBookingDrag);

async function enter(form) {
  const input = new FormData(form);
  currentUser = await authenticateDemoUser(input.get('profile'), input.get('password'));
  writeSession(currentUser.id);
  page = 'home';
  navigate('home');
}

function refreshUsers() {
  users = listProfiles();
  retiredUsers = listProfiles({ includeDisabled: true }).filter(user => user.disabled);
  currentUser = currentUser && getDemoUser(currentUser.id);
}

async function submitManagement(form, run) {
  const submit = form.querySelector('[type="submit"]');
  const errorBox = form.querySelector('.form-error');
  if (submit.disabled) return;
  submit.disabled = true;
  errorBox.hidden = true;
  try { await run(new FormData(form)); }
  catch (error) { errorBox.textContent = error.message; errorBox.hidden = false; }
  finally { submit.disabled = false; }
}

document.addEventListener('click', async event => {
  if (event.target.closest('.skip-link')) { event.preventDefault(); const main = document.querySelector('#main'); main.setAttribute('tabindex', '-1'); main.focus(); return; }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  if (action === 'close') { closeModal(); return; }
  if (action === 'institutional-access' && institutionalAvailable) {
    showInstitutionalAccess({ showModal, closeButton, setProfileCleanup: cleanup => { disposeProfile = cleanup; } });
    return;
  }
  if (action === 'login-recovery') {
    showModal(`${closeButton()}<h2 id="modal-title">Esqueceu a senha?</h2>
      <p class="modal-subtitle">Peça à coordenação para redefinir a senha da sua conta. Na demonstração, o coordenador pode fazer isso em Gerenciar professores.</p>
      <button type="button" class="button secondary full-width" data-action="close">Voltar</button>`);
    return;
  }
  if (action === 'toggle-login-password') {
    const input = document.querySelector('#demo-password');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.setAttribute('aria-pressed', String(show));
    button.innerHTML = icon(show ? 'eye-off' : 'eye');
    return;
  }
  if (!currentUser) return;
  if (action === 'day' && availableDates().includes(button.dataset.date)) {
    selectAgenda(labId, button.dataset.date);
    const selector = `[data-action="day"][data-date="${selectedDate}"]:not(:disabled)`;
    [...app.querySelectorAll(selector)].find(element => element.offsetWidth)?.focus();
  }
  if (action === 'lab') selectAgenda(button.dataset.lab, selectedDate);
  if (action === 'period') { period = button.dataset.value; render(); }
  if (action === 'scope') {
    reservationScope = button.dataset.value;
    if (reservationScope !== 'all') reservationTeacher = 'all';
    render();
    document.querySelector('[data-action="scope"][aria-pressed="true"]')?.focus();
  }
  if (action === 'reset-reservation-filters') {
    reservationLab = reservationDate = reservationTeacher = 'all';
    render();
    document.querySelector('#reservation-lab')?.focus();
  }
  if (action === 'appearance') { selectAppearance(button); return; }
  if (action === 'account') accountModal();
  if (action === 'account-identity') showPersonalInformation();
  if (action === 'account-theme') showPersonalTheme();
  if (action === 'account-password') showPersonalPassword();
  if (action === 'teaching-teachers') showTeachingTeachers();
  if (action === 'edit-teaching') {
    const form = button.closest('#manage-teacher-form');
    const draft = form ? { name: form.elements.namedItem('name').value,
      password: form.elements.namedItem('password').value,
      promote: Boolean(form.elements.namedItem('promote')?.checked) } : null;
    showTeachingEditor(button.dataset.id, draft);
  }
  if (action === 'back-teacher-editor') {
    const form = modal.querySelector('#teaching-form');
    if (form?.returnTeacherDraft) showTeacherEditor(form.dataset.id, form.returnTeacherDraft);
    else showTeachingTeachers();
  }
  if (action === 'add-teaching-row') {
    const rows = modal.querySelector('.teaching-rows');
    rows?.insertAdjacentHTML('beforeend', teachingRow());
    rows?.lastElementChild?.querySelector('input')?.focus();
  }
  if (action === 'remove-teaching-row') {
    button.closest('.teaching-row')?.remove();
    modal.querySelector('[data-action="add-teaching-row"]')?.focus();
  }
  if (action === 'demo-teachers') showDemoTeachers();
  if (action === 'edit-teacher') showTeacherEditor(button.dataset.id);
  if (action === 'remove-teacher') showTeacherRemoval(button.dataset.id);
  if (action === 'agenda-settings') showAgendaSettings();
  if (action === 'demo-info') showDemoInfo();
  if (action === 'logout') {
    if (institutionalAgenda) {
      try { await institutionalAgenda.signOut(); }
      catch (error) { toast(error.message, true); }
      return;
    }
    closeModal();
    currentUser = null;
    writeSession(null);
    page = 'home';
    period = 'Todos';
    reservationScope = 'all';
    reservationTeacher = 'all';
    reservationLab = 'all';
    reservationDate = 'all';
    history.replaceState(null, '', location.pathname + location.search);
    render();
  }
  if (action === 'new-booking' && currentUser.role === 'professor') {
    const fresh = readBookings();
    const sameWeek = availableDates().filter(date => weekStart(date) === weekStart(selectedDate));
    const dates = [selectedDate, ...sameWeek.filter(date => date !== selectedDate)];
    for (const date of dates) {
      const slot = agenda.slots.find(candidate => !isPast(date, candidate.id) &&
        !bookingAt(fresh, labId, date, candidate.id) &&
        !findTeacherConflict(fresh, { teacher: currentUser.id, lab: labId, date, slot: candidate.id }));
      if (slot) { openBooking(labId, date, slot.id); return; }
    }
    toast('Não há horários livres para você neste laboratório e nesta semana.', true);
  }
  if (action === 'notifications') { showNotifications(); return; }
  if (action === 'toggle-booking-teachers' && bookingContext?.canPickTeacher) {
    const list = modal.querySelector('#booking-teachers');
    list.hidden = !list.hidden;
    bookingContext.choosingTeacher = !list.hidden;
    button.setAttribute('aria-expanded', String(!list.hidden));
    if (!list.hidden) (list.querySelector('[aria-pressed="true"]') ?? list.querySelector('button'))?.focus();
    updateConflict();
    return;
  }
  if (action === 'pick-booking-teacher' && bookingContext?.canPickTeacher) {
    const teacher = getDemoUser(button.dataset.teacher);
    if (!teacher || (teacher.role !== 'professor' && teacher.id !== currentUser.id)) return;
    bookingContext.teacher = teacher.id;
    bookingContext.assign = teacher.id !== currentUser.id;
    bookingContext.choosingTeacher = false;
    const recurring = modal.querySelector('.weekly-fields');
    const weekly = modal.querySelector('#booking-weekly');
    recurring.hidden = !bookingContext.assign;
    weekly.disabled = !bookingContext.assign;
    if (!bookingContext.assign) weekly.checked = false;
    modal.querySelector('[data-selected-teacher]').textContent = teacher.name;
    refreshBookingLessons(teacher.id);
    modal.querySelectorAll('[data-action="pick-booking-teacher"]').forEach(option => {
      option.setAttribute('aria-pressed', String(option.dataset.teacher === teacher.id));
    });
    modal.querySelector('#booking-teachers').hidden = true;
    const trigger = modal.querySelector('[data-action="toggle-booking-teachers"]');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-pressed', String(bookingContext.assign));
    (bookingContext.assign ? trigger : button).focus();
    updateConflict();
    return;
  }
  if (action === 'reserve') {
    openBooking(button.dataset.lab, button.dataset.date, button.dataset.slot);
  }
  if (action === 'booking-detail') {
    openBooking(null, null, null, { id: button.dataset.id });
  }
  if (action === 'cancel-request') showCancel(button.dataset.id);
  if (action === 'cancel-confirm') {
    if (button.disabled) return;
    try {
      const fresh = readBookings();
      const booking = fresh.find(b => b.id === button.dataset.id);
      if (booking && (booking.updatedAt ?? '') !== button.dataset.updatedAt) {
        throw new Error('A reserva foi alterada. Feche esta janela e revise os dados antes de cancelar.');
      }
      const reason = modal.querySelector('#booking-justification');
      if (reason && !reason.reportValidity()) return;
      if (!booking) throw new Error('A reserva não está mais disponível.');
      let saved = true;
      button.disabled = true;
      if (institutionalAgenda) {
        await institutionalAgenda.perform({ type: 'cancel', id: booking.id, expectedUpdatedAt: booking.updatedAt, justification: reason?.value });
        bookings = readBookings();
      } else {
        const now = new Date();
        bookings = cancelBooking(fresh, currentUser.id, booking.id, now, users, reason?.value, agenda);
        const notifications = reason ? [bookingNotice('canceled', booking, reason.value.trim(), now, null, agenda.slots)] : [];
        saved = writeBookings(bookings, notifications);
      }
      const released = `[data-action="reserve"][data-lab="${CSS.escape(booking.lab)}"][data-date="${CSS.escape(booking.date)}"][data-slot="${CSS.escape(booking.slot)}"]`;
      if (button.isConnected) refreshAfterBooking(released);
      else if (!modal.open) render();
      toast(saved ? 'Reserva cancelada. O horário está livre novamente.' : 'Reserva cancelada nesta sessão. O navegador não permitiu salvar.', !saved);
    } catch (error) {
      const el = modal.querySelector('.form-error');
      if (el) { el.hidden = false; el.textContent = error.message; }
    } finally { button.disabled = false; }
  }
});
document.addEventListener('change', event => {
  if (['reservation-lab', 'reservation-date', 'reservation-teacher'].includes(event.target.id)) {
    const { id, value } = event.target;
    if (id === 'reservation-lab') reservationLab = value;
    else if (id === 'reservation-date') reservationDate = value;
    else if (currentUser?.role === 'coordinator') reservationTeacher = value;
    render();
    document.getElementById(id)?.focus();
  }
  if (event.target.id === 'demo-profile') {
    const user = getDemoUser(event.target.value);
    if (!user) return;
    document.querySelector('#profile-description').textContent = profileDescription(user);
    const input = document.querySelector('#demo-password');
    input.closest('.login-password').hidden = !user.passwordRequired;
    input.required = user.passwordRequired;
    input.disabled = !user.passwordRequired;
    input.value = '';
    input.type = 'password';
    const toggle = document.querySelector('[data-action="toggle-login-password"]');
    toggle.setAttribute('aria-pressed', 'false');
    toggle.innerHTML = icon('eye');
  }
  const bookingForm = event.target.closest('#booking-form');
  if (bookingForm && bookingContext) {
    if (event.target.id === 'booking-teacher') refreshBookingLessons(event.target.value);
    if (event.target.id === 'booking-subject' && event.target.tagName === 'SELECT') {
      const teacher = bookingFormData(bookingForm).teacher;
      const select = bookingForm.querySelector('#booking-classGroup');
      if (select?.tagName === 'SELECT') select.innerHTML = classOptions(teacher, event.target.value);
    }
    if (event.target.tagName === 'SELECT' || ['booking-date', 'booking-weekly'].includes(event.target.id)) updateConflict();
  }
});
document.addEventListener('submit', async event => {
  if (event.target.id === 'login-form') {
    event.preventDefault();
    void submitManagement(event.target, () => enter(event.target));
    return;
  }
  if (event.target.id === 'personal-password-form') {
    event.preventDefault();
    void submitManagement(event.target, async fields => {
      if (fields.get('password') !== fields.get('confirm')) throw new Error('As senhas não coincidem.');
      if (institutionalAgenda) await institutionalAgenda.changePassword(fields.get('current'), fields.get('password'));
      else await changeDemoPassword(currentUser?.id, fields.get('current'), fields.get('password'));
      refreshUsers();
      render();
      accountModal();
      toast('Senha atualizada.');
    });
    return;
  }
  if (event.target.id === 'teaching-form') {
    event.preventDefault();
    const form = event.target;
    void submitManagement(form, async fields => {
      const subjects = fields.getAll('subject');
      const classes = fields.getAll('classGroup');
      const rows = subjects.map((subject, i) => ({ subject, classGroup: classes[i] }));
      if (institutionalAgenda) await institutionalAgenda.perform({ type: 'teach', id: form.dataset.id, rows });
      else saveTeachingAssignments(currentUser?.id, form.dataset.id, rows);
      refreshUsers();
      render();
      if (form.returnTeacherDraft) showTeacherEditor(form.dataset.id, form.returnTeacherDraft);
      else showTeachingTeachers();
      toast('Disciplinas e turmas atualizadas.');
    });
    return;
  }
  if (event.target.id === 'demo-teacher-form') {
    event.preventDefault();
    void submitManagement(event.target, async fields => {
      if (institutionalAgenda) await institutionalAgenda.perform({
        type: 'add-teacher', name: fields.get('name'), email: fields.get('email'), password: fields.get('password'),
      });
      else await addDemoTeacher(currentUser?.id, fields.get('name'), fields.get('password'));
      refreshUsers();
      showDemoTeachers();
      toast('Professor adicionado.');
    });
    return;
  }
  if (event.target.id === 'manage-teacher-form' || event.target.id === 'remove-teacher-form') {
    event.preventDefault();
    const form = event.target;
    void submitManagement(form, async fields => {
      const remove = form.id === 'remove-teacher-form';
      const changes = {
        name: fields.get('name') ?? undefined, password: fields.get('password'),
        promote: fields.has('promote'), remove,
      };
      if (institutionalAgenda) await institutionalAgenda.perform({ type: 'manage-teacher', id: form.dataset.id, ...changes });
      else await manageDemoTeacher(currentUser?.id, form.dataset.id, changes);
      refreshUsers();
      render();
      showDemoTeachers();
      toast(remove ? 'Acesso removido.' : fields.has('promote') ? 'Professor promovido a coordenador.' : 'Perfil atualizado.');
    });
    return;
  }
  if (event.target.id === 'agenda-settings-form') {
    event.preventDefault();
    const form = event.target;
    void submitManagement(form, async fields => {
      const before = readSettings();
      const slots = before.slots.map(({ id }) => ({ id, start: fields.get('start-' + id), end: fields.get('end-' + id) }));
      const settings = { slots, weeks: Number(fields.get('weeks')) };
      let saved = true;
      if (institutionalAgenda) await institutionalAgenda.perform({ type: 'settings', settings });
      else {
        const result = reviseAgenda(readBookings(), before, settings, currentUser?.id, { users });
        saved = writeBookings(result.bookings, result.notifications, result.settings);
      }
      agenda = readSettings();
      bookings = readBookings();
      refreshAfterBooking();
      toast(saved ? 'Agenda atualizada.' : 'Agenda atualizada nesta sessão.', !saved);
    });
    return;
  }
  if (event.target.id !== 'booking-form') return;
  event.preventDefault();
  const form = event.target;
  const submit = form.querySelector('[type="submit"]');
  if (submit.disabled || !bookingContext) return;
  const errorBox = form.querySelector('.form-error');
  errorBox.hidden = true;
  submit.disabled = true;
  try {
    const input = bookingFormData(form);
    if (bookingContext.choosingTeacher) throw new Error('Selecione o professor antes de confirmar.');
    if (bookingContext.assign && (currentUser.role !== 'coordinator' ||
        !listProfiles().some(user => user.id === input.teacher && user.role === 'professor'))) {
      throw new Error('O professor escolhido não está mais disponível. Selecione outro docente.');
    }
    const consent = document.querySelector('#replace-consent');
    const replaceIds = bookingContext.canChoosePlacement && consent?.checked ? [consent.dataset.conflict] : [];
    const fresh = readBookings();
    agenda = readSettings();
    const { assign: assigned, id: editingId, updatedAt: expectedUpdatedAt, moving } = bookingContext;
    const edited = Boolean(editingId);
    let result;
    let saved = true;
    if (institutionalAgenda) {
      result = await institutionalAgenda.perform({ type: 'reserve', input, assignment: assigned, editingId, expectedUpdatedAt, moving, replaceIds });
    } else {
      result = input.weekly && assigned
        ? applyWeeklyBookings(fresh, currentUser.id, input, { users, agenda })
        : applyBooking(fresh, currentUser.id, input, { editingId, replaceIds, expectedUpdatedAt, allowMove: moving, recurring: assigned, users, agenda });
      saved = writeBookings(result.bookings, result.notifications);
    }
    bookings = readBookings();
    if (!edited) {
      selectedDate = result.booking.date;
      labId = result.booking.lab;
      if (!assigned) period = 'Todos';
      if (page !== 'reservas') history.replaceState(null, '', '#agenda/' + labId + '/' + selectedDate);
    }
    if (form.isConnected) refreshAfterBooking(`[data-action="booking-detail"][data-id="${CSS.escape(result.booking.id)}"]`);
    else if (!modal.open) render();
    toast(saved ? result.replaced ? 'Reserva substituída. A agenda foi atualizada.' : edited ? 'Reserva atualizada.' : result.occurrenceCount ? `${result.occurrenceCount} horários reservados.` : 'Reserva confirmada.' : 'Reserva feita nesta sessão. O navegador não permitiu salvar.', !saved);
  } catch (error) {
    if (form.isConnected) {
      errorBox.hidden = false;
      errorBox.textContent = error.message;
      if (error.conflict && bookingContext?.canChoosePlacement) {
        if (institutionalAgenda) await institutionalAgenda.refresh().catch(() => {});
        updateConflict();
        errorBox.textContent = 'O horário está ocupado. Revise e confirme a substituição abaixo.';
      }
      errorBox.scrollIntoView({ block: 'nearest' });
    }
  } finally { if (form.isConnected) updateConflict(); }
});
modal.addEventListener('click', event => {
  if (event.target === modal) { const rect = modal.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeModal(); }
});
modal.addEventListener('close', () => {
  if (!modal.open) {
    bookingContext = null;
    disposeModalProfile();
  }
});
window.addEventListener('hashchange', route);
subscribe(data => { bookings = data; agenda = readSettings(); if (institutionalAgenda) refreshUsers(); if (!modal.open) render(); });
setInterval(() => { if (currentUser && !modal.open) { bookings = readBookings(); render(); } }, 60000);
if (!institutionalAgenda) subscribeDemoProfiles(() => {
  refreshUsers();
  if (!currentUser) { closeModal(); writeSession(null); }
  if (!modal.open) render();
});
route();
if (!institutionalAgenda) checkInstitutionalAccess().then(available => {
  institutionalAvailable = available;
  const trigger = app.querySelector('.institutional-access');
  if (trigger) trigger.hidden = !available;
});

// RESERVALAB_LOTE_15_V1

// RESERVALAB_LOGO_V17

// RESERVALAB_CARDS_V16

// RESERVALAB_AGENDA_V19_FINAL
