export function profileName(value) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
  return name.length >= 2 && name.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(name) ? name : '';
}
export function validateTeachingAssignments(rows) {
  const teaching = [];
  const seen = new Set();
  for (const row of rows) {
    const subject = String(row.subject ?? '').trim();
    const classGroup = String(row.classGroup ?? '').trim();
    if (!subject && !classGroup) continue;
    if (!subject || !classGroup || subject.length > 90 || classGroup.length > 80) {
      throw new Error('Preencha a disciplina e a turma em cada vínculo.');
    }
    const key = [subject.normalize('NFC').toLocaleLowerCase('pt-BR'), classGroup.normalize('NFC').toLocaleLowerCase('pt-BR')].join('|');
    if (seen.has(key)) throw new Error('Essa disciplina já está vinculada à mesma turma.');
    seen.add(key);
    teaching.push({ subject, classGroup });
  }
  return teaching;
}
