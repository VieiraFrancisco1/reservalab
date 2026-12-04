import { USERS } from './domain.mjs';
import { profileName, validateTeachingAssignments } from './profile-rules.mjs';

const profileKey = 'reservalab:demo-profiles:v1';
const customId = /^demo-docente-[a-f0-9-]{36}$/;
const jpegUrl = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
const encoder = new TextEncoder();

function readChanges() {
  try {
    const records = JSON.parse(localStorage.getItem(profileKey));
    return records && typeof records === 'object' && !Array.isArray(records) ? records : {};
  } catch {
    return {};
  }
}

function saveChanges(records) {
  try {
    localStorage.setItem(profileKey, JSON.stringify(records));
  } catch {
    throw new Error('O navegador não conseguiu salvar o perfil. Libere espaço e tente novamente.');
  }
}

export function demoUsers({ includeDisabled = false } = {}) {
  const records = readChanges();
  const created = Object.entries(records)
    .filter(([id, data]) => customId.test(id) && profileName(data?.name))
    .map(([id, data]) => ({ id, name: data.name, role: 'professor' }));
  return [...USERS, ...created]
    .filter(user => includeDisabled || !records[user.id]?.disabled)
    .map(user => {
      const data = records[user.id];
      return {
        ...user,
        name: profileName(data?.name) || user.name,
        photo: jpegUrl.test(data?.photo ?? '') ? data.photo : '',
        role: data?.role === 'coordinator' ? 'coordinator' : user.role,
        passwordRequired: Boolean(data?.credential),
        teaching: Array.isArray(data?.teaching) ? data.teaching : [],
        disabled: Boolean(data?.disabled),
      };
    });
}

function requireCoordinator(actorId) {
  if (!demoUsers().some(user => user.id === actorId && user.role === 'coordinator')) {
    throw new Error('A coordenação gerencia os docentes.');
  }
}

function validateTeacherName(name, id) {
  const validName = profileName(name);
  if (!validName) throw new Error('Informe um nome de 2 a 80 caracteres.');
  if (demoUsers().some(user => user.id !== id && user.name.localeCompare(validName, 'pt-BR', { sensitivity: 'base' }) === 0)) {
    throw new Error('Já existe um perfil com esse nome. Informe o nome completo.');
  }
  return validName;
}

async function derivePassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, key, 256);
  return [...new Uint8Array(bits)];
}

async function demoCredential(password) {
  if (typeof password !== 'string' || password.trim().length < 8 || password.length > 80) {
    throw new Error('Use uma senha de teste entre 8 e 80 caracteres.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: [...salt], digest: await derivePassword(password, salt) };
}

export async function addDemoTeacher(actorId, name, password) {
  requireCoordinator(actorId);
  const credential = await demoCredential(password);
  requireCoordinator(actorId);
  const validName = validateTeacherName(name);
  const id = 'demo-docente-' + crypto.randomUUID();
  saveChanges({ ...readChanges(), [id]: { name: validName, credential } });
  return validName;
}

export async function authenticateDemoUser(id, password) {
  const user = demoUsers().find(person => person.id === id);
  if (!user) throw new Error('Esse perfil não está disponível.');
  const credential = readChanges()[id]?.credential;
  if (!credential) return user;
  if (typeof password !== 'string' || password.length < 8 || password.length > 80) throw new Error('Confira a senha de teste.');
  const actual = await derivePassword(password, new Uint8Array(credential.salt));
  if (!demoUsers().some(person => person.id === id) || actual.some((byte, index) => byte !== credential.digest[index])) {
    throw new Error('Senha incorreta.');
  }
  return demoUsers().find(person => person.id === id);
}

export async function manageDemoTeacher(actorId, id, changes) {
  requireCoordinator(actorId);
  const person = demoUsers().find(user => user.id === id);
  if (!person || USERS.some(user => user.id === id && user.role === 'coordinator')) {
    throw new Error('Selecione um perfil docente.');
  }
  if (changes.remove && person.role !== 'professor') throw new Error('Selecione um professor para remover.');
  const credential = changes.password ? await demoCredential(changes.password) : null;
  requireCoordinator(actorId);
  const records = readChanges();
  const name = changes.remove ? person.name : validateTeacherName(changes.name ?? person.name, id);
  const next = { ...records[id], name };
  if (credential) next.credential = credential;
  if (changes.promote) next.role = 'coordinator';
  if (changes.remove) next.disabled = true;
  saveChanges({ ...records, [id]: next });
  return next;
}

export function updateDemoProfile(actorId, changes) {
  const person = demoUsers().find(user => user.id === actorId);
  if (!person) throw new Error('Selecione seu perfil.');
  const records = readChanges();
  const { name = person.name, photo = person.photo } = changes;
  if (!profileName(name) || photo && !jpegUrl.test(photo)) throw new Error('Confira os dados do perfil.');
  saveChanges({ ...records, [actorId]: { ...records[actorId], name: validateTeacherName(name, actorId), photo } });
  return demoUsers().find(user => user.id === actorId);
}

export async function changeDemoPassword(actorId, currentPassword, password) {
  await authenticateDemoUser(actorId, currentPassword);
  const original = readChanges()[actorId]?.credential;
  const credential = await demoCredential(password);
  const records = readChanges();
  if (!demoUsers().some(user => user.id === actorId) ||
      JSON.stringify(records[actorId]?.credential) !== JSON.stringify(original)) {
    throw new Error('O acesso mudou. Entre novamente e tente atualizar a senha.');
  }
  saveChanges({ ...records, [actorId]: { ...records[actorId], credential } });
}

export function saveTeachingAssignments(actorId, id, rows) {
  requireCoordinator(actorId);
  const teacher = demoUsers().find(user => user.id === id && user.role === 'professor');
  if (!teacher) throw new Error('Selecione um professor ativo.');
  const teaching = validateTeachingAssignments(rows);
  const records = readChanges();
  saveChanges({ ...records, [id]: { ...records[id], name: teacher.name, teaching } });
  return teaching;
}

export function subscribeDemoProfiles(callback) {
  window.addEventListener('storage', event => {
    if (event.key === profileKey) callback();
  });
}
