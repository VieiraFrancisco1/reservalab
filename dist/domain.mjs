export const TIME_ZONE = 'America/Fortaleza';
export const USERS = Object.freeze([
  { id: 'ana', name: 'Ana Costa', role: 'professor', initials: 'AC' },
  { id: 'bruno', name: 'Bruno Lima', role: 'professor', initials: 'BL' },
  { id: 'camila', name: 'Camila Rocha', role: 'professor', initials: 'CR' },
  { id: 'rafael', name: 'Rafael Sousa', role: 'coordinator', initials: 'RS', lab: '1' },
  { id: 'juliana', name: 'Juliana Alves', role: 'coordinator', initials: 'JA', lab: '2' },
  { id: 'marcos', name: 'Marcos Santos', role: 'coordinator', initials: 'MS', lab: '3' },
]);
export const LABS = Object.freeze([
  { id: '1', name: 'Laboratório 1', number: '01', coordinator: 'rafael', color: 'green' },
  { id: '2', name: 'Laboratório 2', number: '02', coordinator: 'juliana', color: 'blue' },
  { id: '3', name: 'Laboratório 3', number: '03', coordinator: 'marcos', color: 'sand' },
]);
export const SLOTS = Object.freeze([
  { id: '0730', start: '07:30', end: '09:10', period: 'Manhã' },
  { id: '0930', start: '09:30', end: '11:10', period: 'Manhã' },
  { id: '1300', start: '13:00', end: '14:40', period: 'Tarde' },
  { id: '1500', start: '15:00', end: '16:40', period: 'Tarde' },
  { id: '1830', start: '18:30', end: '20:10', period: 'Noite' },
  { id: '2020', start: '20:20', end: '22:00', period: 'Noite' },
]);
export const userById = (id, users = USERS) => users.find(user => user.id === id);
export const labById = id => LABS.find(lab => lab.id === id);
export const slotById = (id, slots = SLOTS) => slots.find(slot => slot.id === id);
export function todayKey(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function clock(now = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
}
export function dateObject(key) { return new Date(key + 'T12:00:00-03:00'); }
export function addDays(key, amount) {
  const date = new Date(key + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
export const DEFAULT_AGENDA = Object.freeze({ weeks: null, slots: SLOTS });

function weekday(date) { return dateObject(date).getUTCDay(); }
function businessDay(date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(dateObject(date).getTime()) &&
    dateObject(date).toISOString().slice(0, 10) === date && weekday(date) > 0 && weekday(date) < 6;
}

export function availableDates(now = new Date(), weeks = null) {
  const start = todayKey(now);
  const offset = (weekday(start) + 6) % 7;
  // Depois de sexta-feira, as semanas liberadas começam na próxima segunda.
  const length = weeks === null ? 15 : weeks * 7 - offset + (offset >= 5 ? 7 : 0);
  return Array.from({ length }, (_, index) => addDays(start, index)).filter(businessDay);
}

export function isPast(date, slotId, now = new Date(), slots = SLOTS) {
  const slot = slotById(slotId, slots);
  return !slot || date < todayKey(now) || (date === todayKey(now) && slot.start <= clock(now));
}

export function bookingTimes(booking, slots = SLOTS) {
  return booking?.times ?? slotById(booking?.slot, slots);
}

export function isPastBooking(booking, now = new Date(), slots = SLOTS) {
  const time = bookingTimes(booking, slots);
  return !time || booking.date < todayKey(now) || (booking.date === todayKey(now) && time.start <= clock(now));
}

export function defaultDate(now = new Date(), agenda = DEFAULT_AGENDA) {
  const dates = availableDates(now, agenda.weeks);
  return dates.find(date => agenda.slots.some(slot => !isPast(date, slot.id, now, agenda.slots))) ?? dates[0];
}

export function formatDate(key, options = {}) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, ...options }).format(dateObject(key));
}
export const bookingAt = (bookings, lab, date, slot) => bookings.find(b => b.lab === lab && b.date === date && b.slot === slot);
export function findTeacherConflict(bookings, input, editingId = null, slots = SLOTS) {
  const target = slotById(input.slot, slots);
  if (!target) return null;
  return bookings.find(b => {
    const existing = bookingTimes(b, slots);
    return b.id !== editingId && b.teacher === input.teacher && b.date === input.date && existing
      && !(b.lab === input.lab && b.slot === input.slot)
      && existing.start < target.end && target.start < existing.end;
  }) ?? null;
}
function requireBookingReason(value) {
  const reason = String(value ?? '').trim();
  if (!reason) throw new Error('Digite a justificativa para continuar.');
  if (reason.length > 500) throw new Error('A justificativa deve ter até 500 caracteres.');
  return reason;
}

export function bookingNotice(kind, booking, justification, now, previous = null, slots = SLOTS) {
  const placement = value => {
    const { lab, date, slot } = value;
    const time = bookingTimes(value, slots);
    return { lab, date, slot, times: time ? { start: time.start, end: time.end } : null };
  };
  return {
    id: globalThis.crypto.randomUUID(),
    recipient: booking.teacher,
    kind,
    placement: placement(booking),
    previous: previous ? placement(previous) : null,
    justification,
    createdAt: now.toISOString(),
    readAt: null,
  };
}

export function applyBooking(bookings, actorId, input, { editingId = null, replaceIds = [], expectedUpdatedAt = null, allowMove = false, recurring = false, now = new Date(), users = USERS, agenda = DEFAULT_AGENDA } = {}) {
  const actor = userById(actorId, users);
  if (!actor) throw new Error('Entre com um perfil de professor.');
  const previous = editingId ? bookings.find(b => b.id === editingId) : null;
  if (editingId && !previous) throw new Error('Esta reserva mudou. Atualize a agenda.');
  if (previous && actor.role !== 'coordinator' && previous.teacher !== actor.id) throw new Error('Você só pode alterar suas próprias reservas.');
  if (previous && expectedUpdatedAt && expectedUpdatedAt !== previous.updatedAt) throw new Error('Esta reserva foi alterada em outra aba. Feche e abra novamente para conferir.');
  const teacher = userById(input.teacher, users);
  if (!labById(input.lab) || !slotById(input.slot, agenda.slots) || !teacher) throw new Error('Selecione um laboratório, horário e professor válidos.');
  const existingDate = previous?.date === input.date;
  const coordinatorSeries = recurring && actor.role === 'coordinator' && businessDay(input.date) && input.date <= addDays(todayKey(now), 366);
  if (!existingDate && !coordinatorSeries && !availableDates(now, agenda.weeks).includes(input.date)) {
    throw new Error('Escolha um dia útil dentro do período liberado.');
  }
  if (isPast(input.date, input.slot, now, agenda.slots)) throw new Error('Este horário já começou. Escolha um próximo horário.');
  if (previous && isPastBooking(previous, now, agenda.slots)) throw new Error('Não é possível alterar uma reserva que já começou.');
  if (actor.role !== 'coordinator' && input.teacher !== actor.id) throw new Error('Você só pode reservar em seu próprio nome.');
  const coordinator = actor.role === 'coordinator';
  const moved = previous && (input.lab !== previous.lab || input.date !== previous.date || input.slot !== previous.slot);
  if (moved && (!coordinator || !allowMove)) {
    throw new Error('O laboratório, a data e o horário da reserva ficam fixos.');
  }
  const conflict = bookingAt(bookings.filter(b => b.id !== editingId), input.lab, input.date, input.slot);
  const teacherConflict = findTeacherConflict(bookings, input, editingId, agenda.slots);
  if (teacherConflict) {
    const error = new Error(`${teacher.name} já tem uma reserva no ${labById(teacherConflict.lab)?.name ?? 'outro laboratório'} neste horário.`);
    error.teacherConflict = teacherConflict;
    throw error;
  }
  if (conflict && (actor.role !== 'coordinator' || !replaceIds.includes(conflict.id))) {
    const error = new Error('Este horário já foi reservado. Confira a agenda antes de continuar.');
    error.conflict = conflict;
    throw error;
  }
  const targetTime = slotById(input.slot, agenda.slots);
  const overlap = bookings.find(other => {
    if (other.id === editingId || other.id === conflict?.id || other.lab !== input.lab || other.date !== input.date) return false;
    const time = bookingTimes(other, agenda.slots);
    return time && time.start < targetTime.end && targetTime.start < time.end;
  });
  if (overlap) throw new Error('O laboratório está ocupado durante parte desse horário.');
  const subject = String(input.subject ?? '').trim().slice(0, 90);
  const classGroup = String(input.classGroup ?? previous?.classGroup ?? '').trim().slice(0, 80);
  if (teacher.teaching?.length && (subject || classGroup)) {
    const matches = teacher.teaching.some(link => link.subject === subject && (!classGroup || link.classGroup === classGroup));
    const legacyPair = previous?.teacher === teacher.id && previous.subject === subject &&
      (previous.classGroup ?? '') === classGroup;
    if (!matches && !legacyPair) throw new Error('Escolha uma disciplina e uma turma vinculadas ao professor.');
  }
  const changedTeacher = previous && previous.teacher !== input.teacher;
  const justification = changedTeacher || conflict ? requireBookingReason(input.justification) : '';
  const booking = {
    id: previous?.id ?? globalThis.crypto.randomUUID(),
    lab: input.lab, date: input.date, slot: input.slot, teacher: input.teacher,
    subject, classGroup,
    student: String(input.student ?? previous?.student ?? '').trim().slice(0, 90),
    createdAt: previous?.createdAt ?? now.toISOString(), updatedAt: now.toISOString(), updatedBy: actor.id,
    ...(previous?.seriesId ? { seriesId: previous.seriesId } : {}),
  };
  const notifications = [];
  if (coordinator) {
    if (changedTeacher) {
      notifications.push(bookingNotice('reassigned-away', previous, justification, now, null, agenda.slots));
      notifications.push(bookingNotice('assigned', booking, justification, now, null, agenda.slots));
    } else if (moved) {
      notifications.push(bookingNotice('rescheduled', booking, justification, now, previous, agenda.slots));
    } else if (!previous && booking.teacher !== actor.id && conflict?.teacher !== booking.teacher) {
      notifications.push(bookingNotice('assigned', booking, justification, now, null, agenda.slots));
    }
    if (conflict && conflict.teacher !== booking.teacher && conflict.teacher !== previous?.teacher) {
      notifications.push(bookingNotice('displaced', conflict, justification, now, null, agenda.slots));
    }
  }
  return { bookings: [...bookings.filter(b => b.id !== editingId && b.id !== conflict?.id), booking], booking, replaced: conflict ?? null, notifications };
}
export function cancelBooking(bookings, actorId, id, now = new Date(), users = USERS, justification = '', agenda = DEFAULT_AGENDA) {
  const actor = userById(actorId, users);
  const booking = bookings.find(b => b.id === id);
  if (!actor || !booking) throw new Error('A reserva não foi encontrada. Atualize a agenda.');
  if (actor.role !== 'coordinator' && booking.teacher !== actor.id) throw new Error('Você só pode cancelar suas próprias reservas.');
  if (isPastBooking(booking, now, agenda.slots)) throw new Error('Esta reserva já começou e não pode ser cancelada.');
  if (actor.role === 'coordinator' && booking.teacher !== actor.id) requireBookingReason(justification);
  return bookings.filter(b => b.id !== id);
}
export function seedBookings(now = new Date()) {
  const dates = availableDates(now);
  const result = [];
  for (const [di, date] of dates.entries()) {
    for (const [li, lab] of LABS.entries()) {
      for (const [si, slot] of SLOTS.entries()) {
        const shouldBook = ((di * 3 + li * 2 + si) % 5 < 2) || (di === 3 && li === 1);
        if (!shouldBook) continue;
        const teacher = USERS[(di + li + si) % USERS.length];
        result.push({ id: `demo-${date}-${lab.id}-${slot.id}`, lab: lab.id, date, slot: slot.id, teacher: teacher.id,
          subject: ['Programação Web', 'Aula prática', 'Banco de Dados', 'Projeto Integrador', 'Redes de Computadores', 'Algoritmos'][(di + si) % 6],
          createdAt: now.toISOString(), updatedAt: now.toISOString(), updatedBy: teacher.id });
      }
    }
  }
  return result;
}


export function validateAgendaSettings(weeks, entries) {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) throw new Error('Escolha de 1 a 52 semanas.');
  const time = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
  const slots = SLOTS.map(original => {
    const entry = entries.find(item => item.id === original.id);
    if (!entry || !time.test(entry.start) || !time.test(entry.end) || entry.start >= entry.end) {
      throw new Error('Cada horário deve terminar depois de começar.');
    }
    const period = entry.start < '12:00' ? 'Manhã' : entry.start < '18:00' ? 'Tarde' : 'Noite';
    return { id: original.id, start: entry.start, end: entry.end, period };
  }).sort((a, b) => a.start.localeCompare(b.start));
  if (slots.some((slot, index) => index && slot.start < slots[index - 1].end)) {
    throw new Error('Os intervalos de reserva não podem se sobrepor.');
  }
  return { weeks, slots };
}

export function reviseAgenda(bookings, oldAgenda, nextAgenda, actorId, { now = new Date(), users = USERS } = {}) {
  if (userById(actorId, users)?.role !== 'coordinator') throw new Error('Somente a coordenação pode editar a agenda.');
  const settings = validateAgendaSettings(nextAgenda.weeks, nextAgenda.slots);
  const notices = [];
  const updated = bookings.map(booking => {
    const before = slotById(booking.slot, oldAgenda.slots);
    const after = slotById(booking.slot, settings.slots);
    if (!before || !after || before.start === after.start && before.end === after.end) return booking;
    if (isPastBooking(booking, now, oldAgenda.slots)) {
      return { ...booking, times: booking.times ?? { start: before.start, end: before.end } };
    }
    if (isPast(booking.date, booking.slot, now, settings.slots)) {
      throw new Error('Uma reserva de hoje passaria para um horário que já começou. Confira os intervalos.');
    }
    notices.push(bookingNotice('rescheduled', booking, '', now,
      { ...booking, times: { start: before.start, end: before.end } }, settings.slots));
    return { ...booking, updatedAt: now.toISOString(), updatedBy: actorId };
  });
  const day = todayKey(now);
  const today = updated.filter(booking => booking.date === day);
  const started = today.filter(booking => isPastBooking(booking, now, settings.slots));
  for (const booking of today.filter(item => !started.includes(item))) {
    const time = bookingTimes(booking, settings.slots);
    if (started.some(other => (other.lab === booking.lab || other.teacher === booking.teacher) &&
        bookingTimes(other, settings.slots)?.start < time.end &&
        time.start < bookingTimes(other, settings.slots)?.end)) {
      throw new Error('O novo horário interfere em uma reserva que já começou. Confira os intervalos de hoje.');
    }
  }
  return { bookings: updated, settings, notifications: notices };
}

export function weeklyBookingDates(start, until, now = new Date()) {
  if (!businessDay(start) || !/^\d{4}-\d{2}-\d{2}$/.test(until) ||
      !Number.isFinite(dateObject(until).getTime()) || dateObject(until).toISOString().slice(0, 10) !== until ||
      start < todayKey(now) || until < start || until > addDays(todayKey(now), 366)) {
    throw new Error('Informe um dia útil e uma data final válida dentro dos próximos 12 meses.');
  }
  const dates = [];
  for (let date = start; date <= until; date = addDays(date, 7)) dates.push(date);
  return dates;
}

export function applyWeeklyBookings(bookings, actorId, input, { now = new Date(), users = USERS, agenda = DEFAULT_AGENDA } = {}) {
  if (userById(actorId, users)?.role !== 'coordinator') throw new Error('Somente a coordenação pode criar reservas semanais.');
  const dates = weeklyBookingDates(input.date, input.repeatUntil, now);
  const seriesId = globalThis.crypto.randomUUID();
  const created = [];
  const conflicts = [];
  for (const date of dates) {
    try {
      const { booking } = applyBooking(bookings, actorId, { ...input, date }, { now, users, agenda, recurring: true });
      created.push({ ...booking, seriesId });
    } catch (error) {
      conflicts.push(`${formatDate(date, { day: '2-digit', month: '2-digit' })} · ${error.message}`);
    }
  }
  if (conflicts.length) throw new Error('A série não foi criada. Confira estas datas:\n' + conflicts.join('\n'));
  const notice = bookingNotice('series', created[0], '', now, null, agenda.slots);
  return {
    bookings: [...bookings, ...created], booking: created[0], occurrenceCount: created.length,
    notifications: input.teacher === actorId ? [] : [{ ...notice, count: created.length, until: dates.at(-1) }],
  };
}
