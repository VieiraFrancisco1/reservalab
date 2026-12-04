import test from 'node:test';
import assert from 'node:assert/strict';
import { addDemoTeacher, demoUsers, updateDemoProfile, authenticateDemoUser, saveTeachingAssignments } from '../dist/demo-profiles.mjs';
import { applyBooking, cancelBooking } from '../dist/domain.mjs';

test('a coordenação pode adicionar um docente de apresentação que entra, edita o nome e reserva', async () => {
  const state = new Map();
  Object.defineProperty(globalThis, 'localStorage', { value: {
    getItem: key => state.get(key) ?? null, setItem: (key, value) => state.set(key, value),
  }, configurable: true });
  await assert.rejects(addDemoTeacher('ana', 'Docente Novo', 'senha-teste-123'), /coordenação/);
  await addDemoTeacher('rafael', 'Docente Novo', 'senha-teste-123');
  const teacher = demoUsers().find(user => user.name === 'Docente Novo');
  assert.equal(teacher.role, 'professor');
  await assert.rejects(authenticateDemoUser(teacher.id, 'senha-incorreta'), /Senha incorreta/);
  assert.equal((await authenticateDemoUser(teacher.id, 'senha-teste-123')).id, teacher.id);
  assert.throws(() => saveTeachingAssignments('ana', teacher.id, []), /coordenação/);
  saveTeachingAssignments('rafael', teacher.id, [{ subject: 'PWII', classGroup: 'S5' }]);
  assert.deepEqual(demoUsers().find(user => user.id === teacher.id).teaching, [{ subject: 'PWII', classGroup: 'S5' }]);
  updateDemoProfile(teacher.id, { name: 'Docente Atualizado' });
  assert.equal(demoUsers().find(user => user.id === teacher.id).name, 'Docente Atualizado');
  assert.equal(demoUsers().find(user => user.id === 'ana').name, 'Ana Costa');
  const users = demoUsers();
  const now = new Date('2026-11-25T11:00:00Z');
  const { booking } = applyBooking([], teacher.id, {
    lab: '1', date: '2026-11-26', slot: '0730', teacher: teacher.id,
  }, { now, users });
  assert.equal(booking.teacher, teacher.id);
  assert.deepEqual(cancelBooking([booking], teacher.id, booking.id, now, users), []);
});
