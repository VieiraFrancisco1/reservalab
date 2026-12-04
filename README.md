# ReservaLab

Sistema de reservas dos três laboratórios do IFCE — Campus Boa Viagem.

[Site oficial](https://reservalab-ifce.web.app/) · [Protótipo no Figma](https://www.figma.com/design/H3irZVhZBTx4tlFAi6vWiq)

## Funcionalidades

- Agenda semanal por laboratório, com horários disponíveis, reservados e encerrados.
- Acesso institucional por e-mail e senha, com permissões de docente e coordenação.
- Reservas em nome próprio ou, pela coordenação, para outros docentes, inclusive séries semanais.
- Cadastro de docentes, vínculos de disciplinas e turmas, horários e semanas liberadas.
- Filtros de reservas por laboratório, dia e, para a coordenação, professor.
- Personalização de cores, perfil e foto; interface responsiva.

A versão institucional usa o Firebase Authentication e o Firestore. A API roda no Vercel e valida as permissões antes de acessar o banco. As regras do Firestore bloqueiam o acesso direto do navegador. A demonstração local usa perfis fictícios e armazenamento do navegador.

## Estrutura

| Pasta / arquivo | Finalidade |
| --- | --- |
| `dist/` | Interface, agenda, autenticação e imagens |
| `api/` | Rotas da API |
| `server/` | Regras da API, permissões e integração com Firebase |
| `tests/` | Testes automatizados |
| `firebase.json`, `firestore.rules` | Configuração de hospedagem e regras |

## Desenvolvimento

Com Node.js 24, instale as dependências e execute os testes:

```bash
npm ci
npm run check
npm test
npx http-server dist -p 4173
```

Acesse http://localhost:4173 para a demonstração. O ambiente institucional exige uma conta autorizada e os serviços configurados.

## Publicação

O site oficial é hospedado no projeto Firebase `reservalabb`, no endereço `reservalab-ifce.web.app`. A API institucional usa o projeto Vercel `reservalab-ifce-bv`.

A publicação da interface, quando autorizada, utiliza:

```bash
npx firebase-tools deploy --only hosting --project reservalabb
npx firebase-tools hosting:clone reservalabb:live reservalab-ifce:live --project reservalabb
```

As credenciais e a identidade de serviço são configuradas fora do repositório. Não versionar tokens, chaves privadas, arquivos .env ou dados reais de usuários.

A branch `main` guarda a versão estável. O GitHub Actions verifica a sintaxe e roda os testes em cada pull request antes da integração.
