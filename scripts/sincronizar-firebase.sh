#!/usr/bin/env bash
set -euo pipefail

# Executar na pasta ReservaLab-Firebase que já está sendo usada no Cloud Shell.
origem="$(pwd -P)"
scripts="$(cd "$(dirname "$0")" && pwd -P)"
test -f "$origem/firebase.json" && test -f "$origem/dist/app.mjs" || {
  echo "Abra primeiro a pasta original ReservaLab-Firebase." >&2; exit 1;
}

# A V19 ja inclui a compatibilidade com a V16.
# Sincronizar o que esta publicado, sem reaplicar ZIPs ou fazer deploy.
python3 - <<'PY'
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import quote
import hashlib, time

root = Path("dist")
marker = "RESERVALAB_AGENDA_V19_FINAL"
for name in ("app.mjs", "styles.css", "index.html"):
    p = root / name
    if not p.is_file() or marker not in p.read_text(encoding="utf-8"):
        raise SystemExit(f"V19 nao confirmada em {name}. Nao alterei o site nem o GitHub.")
for name in ("app.mjs", "styles.css", "index.html"):
    url = "https://reservalab-ifce.web.app/" + quote(name) + "?sync=" + str(time.time_ns())
    req = Request(url, headers={"Cache-Control": "no-cache", "User-Agent": "ReservaLab-Sync"})
    with urlopen(req, timeout=30) as response:
        remote = response.read()
    local = (root / name).read_bytes()
    if hashlib.sha256(local).digest() != hashlib.sha256(remote).digest():
        raise SystemExit(f"{name} local diferente do site publicado. Nao houve envio ao GitHub.")
    print("Versao publicada conferida:", name)
print("V19 confirmada. Nenhum ZIP anterior necessario.")
PY

# Recuperar a API a partir do deploy que corrigiu o CORS, não da versão antiga.
# Nenhuma variável de ambiente ou conta de serviço é baixada.
if ! npx --yes vercel@68.6.0 whoami >/dev/null 2>&1; then
  npx --yes vercel@68.6.0 login
fi
recuperado="$(mktemp -d)"
export RECUPERADO="$recuperado"
python3 - <<'PY'
import base64, hashlib, json, os, pathlib, subprocess
root = pathlib.Path(os.environ["RECUPERADO"])
deployment = "dpl_3YZA9TjknMCjmLf9AxGzvtUVKtLG"
team = "team_BbrNKoTToNLRUXri9GTXD7LB"
files = {
    "api/agenda.mjs": "2941d47c405106f6e22214c761287ad465092a41",
    "api/profile.mjs": "a001a853087a8a2b22a3eb136e037fddbc3679f5",
    "package-lock.json": "b353d576c08b31123148423ec6a756d5c6c8c878",
    "package.json": "ff6d51d49a7039e0fcd845f3798e4cf94749de13",
    "server/agenda-actions.mjs": "35fd36eab97a75dac8de34c29aaf972759ac1431",
    "server/agenda-cors-original.mjs": "a82c65c26a4c5979a27186cdcd94d25e67b8706f",
    "server/firebase-admin.mjs": "a063baffaa8818a67618b2f6ebf0e186504ca7bf",
    "server/firebase-agenda-api.mjs": "75d4eee12be76927248c4aacad85d837aa314d99",
    "server/profile-api.mjs": "470a2f31c08f700197e5a6d7bbb2d5201462d180",
    "vercel.json": "c98335d2ca47e748002900e52c579c563e218a28",
}
for name, sha in files.items():
    url = f"/v8/deployments/{deployment}/files/{sha}?teamId={team}"
    raw = subprocess.check_output(["npx", "--yes", "vercel@68.6.0", "api", url, "-X", "GET"])
    payload = json.loads(raw)
    payload = payload.get("result", payload)
    data = base64.b64decode(payload["data"], validate=True)
    if hashlib.sha1(data).hexdigest() != sha:
        raise SystemExit(f"Falha de integridade: {name}")
    dest = root / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    print("Recuperado:", name)
PY

# Usar a conta GitHub autenticada do dono do projeto.
gh auth status --hostname github.com || gh auth login --hostname github.com --web --git-protocol https
test "$(gh api user --jq .login | tr '[:upper:]' '[:lower:]')" = "vieirafrancisco1" || {
  echo "Entre na conta VieiraFrancisco1 antes de enviar o codigo."; exit 1;
}
gh auth setup-git
repo="$(mktemp -d)/reservalab"
git clone --branch atualizacao-firebase https://github.com/VieiraFrancisco1/reservalab.git "$repo"
cd "$repo"
login="$(gh api user --jq .login)"
id="$(gh api user --jq .id)"
nome="$(gh api user --jq '.name // .login')"
git config user.name "$nome"
git config user.email "$id+$login@users.noreply.github.com"

# Copiar uma lista explícita de arquivos de código, não o conteúdo inteiro
# da conta, backups, chaves privadas, exportações de dados ou node_modules.
export ORIGEM="$origem"
python3 - <<'PY'
from pathlib import Path
import os, shutil, re
src=Path(os.environ["ORIGEM"])
backend=Path(os.environ["RECUPERADO"])
dst=Path.cwd()
files = ["agenda-runtime.mjs", "app.mjs", "demo-profiles.mjs", "domain.mjs",
    "favicon.svg", "firebase-config.mjs", "firebase-login.mjs", "index.html",
    "institutional.mjs", "login-calendar.webp", "login-campus-mobile.webp",
    "login-campus.webp", "login-wordmark.webp", "profile-rules.mjs",
    "profile.mjs", "reservalab-logo.webp", "reservalab-header.svg",
    "start.mjs", "store.mjs", "styles.css", "ui.mjs"]
pairs=[(src/"dist"/name,dst/"dist"/name) for name in files]
pairs += [(src/name,dst/name) for name in ["firebase.json","firestore.rules"]]
pairs += [(p,dst/p.relative_to(backend)) for p in backend.rglob("*") if p.is_file()]
for p, target in pairs:
    if not p.is_file():
        raise SystemExit(f"Arquivo de origem ausente: {p.name}")
    if p.suffix in (".mjs",".json",".rules",".html"):
        s=p.read_text(encoding="utf-8")
        if re.search(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\"private_key\"\s*:\s*\"[^\"\\]{12,}",s):
            raise SystemExit(f"Possivel chave privada em {p.name}. Revise antes de enviar.")
for p, target in pairs:
    target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(p,target)
PY

commitir() {
  if ! git diff --cached --quiet; then
    git commit -m "$1"
  fi
}
git add api server package.json package-lock.json vercel.json
commitir "Integra a API institucional e autoriza o novo dominio"
git add firebase.json firestore.rules dist/firebase-config.mjs dist/firebase-login.mjs dist/start.mjs dist/agenda-runtime.mjs
commitir "Configura autenticacao e hospedagem no Firebase"
git add dist
commitir "Atualiza agenda, reservas e identidade visual do sistema"

python3 - <<'PY'
from pathlib import Path
p=Path("README.md")
p.write_text("""# ReservaLab

Sistema de reservas dos laboratorios do IFCE - Campus Boa Viagem.

Site: https://reservalab-ifce.web.app/

## Funcionamento

O acesso institucional usa e-mail e senha do Firebase Authentication. A
agenda e os perfis sao atendidos pela API no Vercel, com dados no Firestore.
A coordenacao gerencia docentes, disciplinas, turmas, horarios e reservas.
Os professores consultam a agenda, reservam horarios livres e acompanham
suas reservas. As cores da interface podem ser personalizadas no perfil.

## Estrutura

- dist/: interface web, login e agenda.
- api/ e server/: API institucional e validacao de permissoes.
- firebase.json e firestore.rules: hospedagem e regras do Firestore.
- tests/: testes do projeto.

## Desenvolvimento

Use Node.js e execute npm ci, npm run check e npm test. Os testes devem ser
revisados quando houver mudancas de dominio ou de comportamento.
As credenciais privadas da API ficam configuradas no ambiente do Vercel,
fora do repositorio.

A main e a branch estavel. As alteracoes passam por uma branch de trabalho
e revisao antes da integracao.
""",encoding="utf-8")
PY
git add README.md
commitir "Atualiza documentacao do ReservaLab"

# Verifica sintaxe de todos os modulos, antes de subir a branch.
while IFS= read -r -d '' arquivo; do node --check "$arquivo"; done < <(find dist api server -name '*.mjs' -print0)
git push origin atualizacao-firebase
echo "Codigo enviado: https://github.com/VieiraFrancisco1/reservalab/tree/atualizacao-firebase"
# O PR permanece aberto para revisar a integracao; nao força a main.
if ! gh pr view atualizacao-firebase --json url --jq .url 2>/dev/null; then
  gh pr create --base main --head atualizacao-firebase --draft \
    --title "Atualiza ReservaLab para a versao institucional" \
    --body "Sincroniza a versao publicada no Firebase e a API do Vercel. Inclui os ajustes de agenda, professores, reservas e identidade visual. Conferir os testes e o login institucional antes de integrar."
fi
echo "Sincronizacao concluida."
