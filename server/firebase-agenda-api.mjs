import { addDays, DEFAULT_AGENDA, todayKey } from '../dist/domain.mjs';
import { profileName, validateTeachingAssignments } from '../dist/profile-rules.mjs';
import { AgendaRequestError, applyAgendaAction } from './agenda-actions.mjs';

const profileRoles = ['coordinator', 'professor', 'receptionist'];
const accountErrors = {
  'auth/email-already-exists': 'Já existe uma conta com esse e-mail.',
  'auth/invalid-email': 'Informe um e-mail válido.',
  'auth/invalid-password': 'Escolha uma senha válida.',
  'auth/user-not-found': 'Esta conta não está disponível.',
};

function firebaseProfile(user) {
  return {
    id: user.uid,
    name: profileName(user.displayName) || profileName(user.email?.split('@')[0]) || 'Usuário',
    role: user.customClaims?.role,
    disabled: user.disabled,
  };
}

function nameFrom(value) {
  const name = profileName(value);
  if (!name) throw new AgendaRequestError(400, 'Informe um nome de 2 a 80 caracteres.');
  return name;
}

function passwordFrom(value) {
  if (typeof value !== 'string' || value.length > 80 || value.trim().length < 8) {
    throw new AgendaRequestError(400, 'Use uma senha de 8 a 80 caracteres.');
  }
  return value;
}

async function identify(auth, authorization) {
  const token = typeof authorization === 'string' && authorization.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new AgendaRequestError(401, 'Entre no ReservaLab novamente.');
  let decoded;
  try {
    decoded = await auth.verifyIdToken(token);
  } catch (error) {
    if (error.code === 'auth/internal-error') throw error;
    throw new AgendaRequestError(401, 'Sua sessão expirou. Entre novamente.');
  }
  let user;
  try { user = await auth.getUser(decoded.uid); }
  catch (error) {
    if (error.code === 'auth/user-not-found') throw new AgendaRequestError(401, 'Sua sessão foi encerrada. Entre novamente.');
    throw error;
  }
  if (user.disabled || decoded.auth_time * 1000 < Date.parse(user.tokensValidAfterTime)) {
    throw new AgendaRequestError(401, 'Sua sessão foi encerrada. Entre novamente.');
  }
  const actor = firebaseProfile(user);
  if (!profileRoles.includes(actor.role)) throw new AgendaRequestError(403, 'A coordenação precisa liberar o seu perfil.');
  return actor;
}

export function createFirebaseAgendaApi({ auth, db }) {
  const agendaRef = db.doc('reservalab/agenda');
  const directoryRef = db.doc('reservalab/directory');
  const bookingsRef = db.collection('bookings');
  const profilesRef = db.collection('profiles');
  const noticesFor = uid => profilesRef.doc(uid).collection('notifications');

  async function ensureProfile(profile) {
    const ref = profilesRef.doc(profile.id);
    const current = (await ref.get()).data();
    if (!current || current.role !== profile.role || current.disabled !== profile.disabled) {
      // Preserve teaching assignments and any profile edits already saved in the app.
      const name = current?.name || profile.name;
      await ref.set({ ...profile, name }, { merge: true });
    }
  }

  async function initializeDirectory() {
    if ((await directoryRef.get()).exists) return;
    let pageToken;
    do {
      const result = await auth.listUsers(100, pageToken);
      await Promise.all(result.users
        .map(firebaseProfile)
        .filter(profile => profileRoles.includes(profile.role))
        .map(ensureProfile));
      pageToken = result.pageToken;
    } while (pageToken);
    await directoryRef.set({ initializedAt: new Date().toISOString() });
  }

  async function readState(reader, actor, fromDate) {
    const [agenda, bookings, profiles, notices] = await Promise.all([
      reader.get(agendaRef),
      reader.get(bookingsRef.where('date', '>=', fromDate)),
      reader.get(profilesRef),
      reader.get(noticesFor(actor.id).orderBy('createdAt', 'desc').limit(120)),
    ]);
    const snapshot = agenda.data();
    const users = profiles.docs.map(doc => ({ ...doc.data(), id: doc.id }));
    const current = users.find(user => user.id === actor.id);
    if (current) Object.assign(current, actor, { name: current.name });
    else users.push(actor);
    return {
      actorId: actor.id,
      bookings: bookings.docs.map(doc => ({ ...doc.data(), id: doc.id })),
      settings: snapshot?.settings ?? DEFAULT_AGENDA,
      changedAt: snapshot?.changedAt ?? 0,
      users,
      notifications: notices.docs.map(doc => ({ ...doc.data(), id: doc.id })),
    };
  }

  function forClient(state, actor) {
    return {
      actorId: actor.id,
      bookings: state.bookings.map(({ student, ...booking }) => ({
        ...booking,
        ...(actor.role === 'coordinator' || actor.role === 'receptionist' || actor.id === booking.teacher ? { student: student ?? '' } : {}),
      })),
      settings: state.settings,
      users: state.users.map(({ photo, teaching, ...user }) => ({
        ...user,
        ...(user.id === actor.id ? { photo: photo ?? '' } : {}),
        ...(user.id === actor.id || actor.role === 'coordinator' ? { teaching: teaching ?? [] } : {}),
      })),
      notifications: state.notifications,
    };
  }

  async function sendState(actor) {
    const today = todayKey();
    const fromDate = addDays(today, -6);
    return db.runTransaction(async txn => forClient(await readState(txn, actor, fromDate), actor), { readOnly: true });
  }

  async function changeAgenda(actor, action) {
    // Serialize mutations of the entire agenda, including overlaps in different labs.
    return db.runTransaction(async txn => {
      const state = await readState(txn, actor, todayKey());
      const now = new Date(Math.max(Date.now(), state.changedAt + 1));
      const result = applyAgendaAction(action, {
        ...state,
        users: state.users.filter(user => !user.disabled && user.role !== 'receptionist'),
      }, actor, now);
      const original = new Map(state.bookings.map(booking => [booking.id, booking]));
      const replacements = new Map(result.bookings.map(booking => [booking.id, booking]));
      for (const [id, booking] of replacements) {
        if (booking !== original.get(id)) txn.set(bookingsRef.doc(id), booking);
      }
      for (const id of original.keys()) {
        if (!replacements.has(id)) txn.delete(bookingsRef.doc(id));
      }
      for (const notice of result.notifications) {
        txn.set(noticesFor(notice.recipient).doc(notice.id), notice);
      }
      txn.set(agendaRef, { changedAt: now.getTime(), settings: result.settings ?? state.settings });
      return { booking: result.booking, replaced: Boolean(result.replaced), occurrenceCount: result.occurrenceCount };
    });
  }

  async function activeTeacher(id) {
    if (typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id)) {
      throw new AgendaRequestError(400, 'Selecione um docente ativo.');
    }
    const user = await auth.getUser(id);
    if (user.disabled || user.customClaims?.role !== 'professor') {
      throw new AgendaRequestError(409, 'Selecione um docente ativo.');
    }
    return user;
  }

  async function manage(actor, action) {
    if (actor.role !== 'coordinator') {
      throw new AgendaRequestError(403, 'Somente a coordenação pode gerenciar docentes.');
    }
    if (action.type === 'add-teacher') {
      const displayName = nameFrom(action.name);
      const password = passwordFrom(action.password);
      const email = String(action.email ?? '').trim();
      const user = await auth.createUser({ email, password, displayName, disabled: true });
      try {
        await auth.setCustomUserClaims(user.uid, { role: 'professor' });
        await profilesRef.doc(user.uid).set({ id: user.uid, name: displayName, role: 'professor', disabled: true });
        await auth.updateUser(user.uid, { disabled: false });
        await profilesRef.doc(user.uid).update({ disabled: false });
      } catch (error) {
        try {
          await auth.updateUser(user.uid, { disabled: true });
        } catch {
          console.error('ReservaLab: não foi possível desabilitar uma conta incompleta.');
        }
        throw error;
      }
      return;
    }
    const user = await activeTeacher(action.id);
    if (action.type === 'teach') {
      if (!Array.isArray(action.rows) || action.rows.length > 100) {
        throw new AgendaRequestError(400, 'Confira os vínculos informados.');
      }
      let teaching;
      try { teaching = validateTeachingAssignments(action.rows); }
      catch (error) { throw new AgendaRequestError(400, error.message); }
      await ensureProfile(firebaseProfile(user));
      await profilesRef.doc(user.uid).update({ teaching });
      return;
    }
    if (action.remove) {
      await auth.updateUser(user.uid, { disabled: true });
      await auth.revokeRefreshTokens(user.uid);
      await profilesRef.doc(user.uid).set({ ...firebaseProfile(user), disabled: true }, { merge: true });
      return;
    }
    const name = nameFrom(action.name);
    const password = action.password ? passwordFrom(action.password) : undefined;
    await auth.updateUser(user.uid, { displayName: name, ...(password ? { password } : {}) });
    const role = action.promote === true ? 'coordinator' : 'professor';
    if (role === 'coordinator') await auth.setCustomUserClaims(user.uid, { ...user.customClaims, role });
    await profilesRef.doc(user.uid).set({ ...firebaseProfile(user), name, role }, { merge: true });
  }

  async function updateOwnProfile(actor, action) {
    const changes = action.changes ?? {};
    if (Object.hasOwn(changes, 'photo')) {
      const { photo } = changes;
      if (typeof photo !== 'string' || photo.length > 240000 ||
          (photo && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(photo))) {
        throw new AgendaRequestError(400, 'Escolha uma foto JPEG menor.');
      }
      await profilesRef.doc(actor.id).set({ photo }, { merge: true });
    } else {
      const name = nameFrom(changes.name);
      await auth.updateUser(actor.id, { displayName: name });
      await profilesRef.doc(actor.id).set({ name }, { merge: true });
    }
  }

  async function markRead(actor) {
    const unread = await noticesFor(actor.id).where('readAt', '==', null).limit(120).get();
    if (unread.empty) return;
    const batch = db.batch();
    const readAt = new Date().toISOString();
    for (const notice of unread.docs) batch.update(notice.ref, { readAt });
    await batch.commit();
  }

  return async ({ authorization, method, action }) => {
    try {
      const actor = await identify(auth, authorization);
      if (method === 'GET') {
        await ensureProfile(actor);
        if (actor.role === 'coordinator') await initializeDirectory();
        return Response.json(await sendState(actor));
      }
      let result;
      switch (action?.type) {
        case 'reserve':
        case 'cancel':
        case 'settings': result = await changeAgenda(actor, action); break;
        case 'add-teacher':
        case 'manage-teacher':
        case 'teach': await manage(actor, action); break;
        case 'profile': await updateOwnProfile(actor, action); break;
        case 'read-notifications': await markRead(actor); break;
        default: throw new AgendaRequestError(400, 'Ação inválida.');
      }
      return Response.json({ state: await sendState(actor), result });
    } catch (error) {
      if (error instanceof AgendaRequestError) {
        return Response.json({ error: error.message, conflict: error.conflict }, { status: error.status });
      }
      if (Object.hasOwn(accountErrors, error.code)) return Response.json({ error: accountErrors[error.code] }, { status: 400 });
      console.error('Falha na agenda institucional:', error.code ?? error.name);
      return Response.json({ error: 'A agenda institucional está indisponível. Tente novamente.' }, { status: 503 });
    }
  };
}
