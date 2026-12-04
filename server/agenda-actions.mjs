import { applyBooking, applyWeeklyBookings, bookingNotice, cancelBooking, reviseAgenda } from '../dist/domain.mjs';

export class AgendaRequestError extends Error {
  constructor(status, message, conflict = null) {
    super(message);
    this.status = status;
    this.conflict = conflict;
  }
}

export function applyAgendaAction(action, state, actor, now) {
  const { bookings, settings: agenda, users } = state;
  const options = { now, users, agenda };
  if (!['coordinator', 'professor'].includes(actor.role)) {
    throw new AgendaRequestError(403, 'Este perfil pode apenas consultar a agenda.');
  }
  try {
    switch (action.type) {
      case 'reserve': {
        const { input, editingId = null, expectedUpdatedAt, assignment, moving, replaceIds } = action;
        if (editingId && typeof expectedUpdatedAt !== 'string') throw new Error('Abra a reserva novamente.');
        if (assignment && (actor.role !== 'coordinator' || users.find(user => user.id === input.teacher)?.role !== 'professor')) {
          throw new Error('Selecione um docente ativo para atribuir a reserva.');
        }
        if (input.weekly) {
          if (!assignment || editingId || moving) throw new Error('Selecione um novo horário para a série.');
          return applyWeeklyBookings(bookings, actor.id, input, options);
        }
        return applyBooking(bookings, actor.id, input, {
          ...options, editingId, expectedUpdatedAt, recurring: assignment === true, allowMove: moving === true,
          replaceIds: Array.isArray(replaceIds) ? replaceIds.slice(0, 1) : [],
        });
      }
      case 'cancel': {
        const booking = bookings.find(item => item.id === action.id);
        if (!booking || booking.updatedAt !== action.expectedUpdatedAt) {
          throw new Error('A reserva mudou. Abra os detalhes novamente antes de cancelar.');
        }
        const remaining = cancelBooking(bookings, actor.id, booking.id, now, users, action.justification, agenda);
        const notifications = booking.teacher === actor.id ? [] : [
          bookingNotice('canceled', booking, String(action.justification ?? '').trim(), now, null, agenda.slots),
        ];
        return { bookings: remaining, booking, notifications };
      }
      case 'settings':
        return reviseAgenda(bookings, agenda, action.settings, actor.id, { now, users });
      default:
        throw new AgendaRequestError(400, 'Ação inválida.');
    }
  } catch (error) {
    if (error instanceof AgendaRequestError) throw error;
    if (error instanceof TypeError) throw new AgendaRequestError(400, 'Confira os dados enviados.');
    throw new AgendaRequestError(409, error.message, error.conflict?.id ?? null);
  }
}
