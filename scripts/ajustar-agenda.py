#!/usr/bin/env python3
"""Ajusta a agenda semanal sem alterar as regras de reserva."""
import re
from pathlib import Path
import subprocess
import tempfile

root = Path.cwd()
app, css, html = (root / "dist" / name for name in ("app.mjs", "styles.css", "index.html"))
if not all(p.is_file() for p in (app, css, html)):
    raise SystemExit("Execute na pasta ReservaLab-Firebase.")

a, c, h = [p.read_text(encoding="utf-8") for p in (app, css, html)]
marker = "RESERVALAB_AGENDA_V19"
if all(marker in s for s in (a,c,h)):
    print("Agenda ja atualizada.")
    raise SystemExit(0)
if any(marker in s for s in (a,c,h)):
    raise SystemExit("Atualizacao parcial. Confira os arquivos antes de continuar.")
if "RESERVALAB_CARDS_V16" not in a or "RESERVALAB_AGENDA_V18" not in c:
    raise SystemExit("Aplique primeiro os pacotes V16 e V18.")

old = """    <span class="rl-card-avatar" aria-hidden="true">"""
if a.count(old) != 1:
    raise SystemExit("Identidade do card nao localizada.")

start = a.index(old)
end = a.index('\n  </div>', start)
# A disciplina vem primeiro. Foto e nome formam uma única identificação.
new = """    <div class="rl-card-labels">
      <span class="rl-card-subject" title="PLACEHOLDER_SUBJECT">PLACEHOLDER_SUBJECT</span>
      <span class="rl-card-person">
        <span class="rl-card-avatar" aria-hidden="true">PLACEHOLDER_AVATAR</span>
        <strong class="rl-card-teacher" title="PLACEHOLDER_NAME">PLACEHOLDER_NAME</strong>
      </span>
    </div>"""
new = new.replace("PLACEHOLDER_SUBJECT", "$"+"{h(subject)}").replace("PLACEHOLDER_NAME", "$"+"{h(name)}").replace("PLACEHOLDER_AVATAR", "$"+"{avatar(teacher, teacher.photo)}")
a = a[:start] + new + a[end:] + "\n// " + marker + "\n"
c += """
/* RESERVALAB_AGENDA_V19 */
.calendar-grid .rl-card-identity,
.calendar-grid .rl-card-labels { width:100%; min-width:0; }
.calendar-grid .rl-card-labels {
  display:grid; grid-template-columns:minmax(0, .8fr) minmax(0, 1.6fr);
  gap:6px; align-items:center;
}
.calendar-grid .rl-card-person {
  display:flex; align-items:center; gap:5px; min-width:0;
}
.calendar-grid .rl-card-labels > .rl-card-subject {
  max-width:none; width:100%; min-width:0; font-weight:700;
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}
.calendar-grid .rl-card-person > .rl-card-teacher {
  display:block; flex:1 1 auto; min-width:0; overflow:hidden;
  text-overflow:ellipsis; white-space:nowrap; font-size:clamp(.72rem,.8vw,.9rem);
  font-weight:800; color:var(--text,#192923); line-height:1.2;
}
.calendar-grid .rl-card-person > .rl-card-avatar {
  flex:0 0 25px; width:25px; height:25px;
}
@container (max-width:175px) {
  .calendar-grid .rl-card-labels { grid-template-columns:minmax(0, .72fr) minmax(0, 1.65fr); gap:3px; }
  .calendar-grid .rl-card-person { gap:3px; }
  .calendar-grid .rl-card-person > .rl-card-avatar { width:20px; height:20px; flex-basis:20px; }
  .calendar-grid .rl-card-person > .rl-card-teacher { font-size:.7rem; }
  .calendar-grid .rl-card-labels > .rl-card-subject { font-size:.7rem; }
}
@media (max-width:760px) {
  .calendar-grid .rl-card-person > .rl-card-avatar { width:30px; height:30px; flex-basis:30px; }
  .calendar-grid .rl-card-person > .rl-card-teacher { font-size:.84rem; }
}
@media (min-width:1000px) {
  #app:has(.calendar-layout) > .site-header .header-inner { position:relative; }
  #app:has(.calendar-layout) > .site-header .main-nav {
    grid-column:2;
    position:relative;
    left:calc((clamp(190px,13vw,240px) + 22px) / 2);
    transform:none;
  }
  #app:has(.calendar-layout) > .site-header .header-actions { grid-column:3; }
  .calendar-main > .calendar-toolbar {
    grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);
  }
  .calendar-main > .calendar-toolbar .calendar-week {
    grid-column:2; grid-row:1; justify-self:center;
  }
}
@media (min-width:1000px) and (max-width:1250px) {
  .calendar-main > .calendar-toolbar .calendar-periods {
    grid-column:1/-1; grid-row:2;
  }
  #app:has(.calendar-layout) > .site-header .main-nav { gap:4px; }
  #app:has(.calendar-layout) > .site-header .main-nav a { padding-inline:8px; }
}
"""
h, n = re.subn(r'href="\./styles\.css(?:\?[^"<>]*)?"', 'href="./styles.css?v=agenda19"', h, count=1)
if n != 1:
    raise SystemExit("Link CSS nao localizado.")
h += "\n<!-- " + marker + " -->\n"
with tempfile.TemporaryDirectory() as temp:
    p = Path(temp) / "app.mjs"
    p.write_text(a, encoding="utf-8")
    subprocess.run(["node", "--check", str(p)], check=True)
# Preserve the original files outside dist.
import datetime, shutil
backup = Path.home() / ("reservalab-backup-v19-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
backup.mkdir()
for p in (app, css, html):
    shutil.copy2(p, backup / p.name)
try:
    for p, content in zip((app, css, html), (a,c,h)):
        p.write_text(content, encoding="utf-8")
except Exception:
    for p in (app, css, html):
        shutil.copy2(backup / p.name, p)
    raise
print("Menu alinhado com a semana e professor ao lado da disciplina. Backup:", backup)
