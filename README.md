# ci-comun

Workflows reutilizables de CI y despliegue para los proyectos personales de diesanper. Es **público**
a propósito: un workflow de un repo privado no se puede reutilizar desde otra cuenta.

## Reglas

- **Solo genérico.** Sin secretos, sin nombres de máquinas ni hosts y sin URLs de producción. Lo
  propio de cada proyecto llega por `inputs`.
- **Nada se ejecuta aquí.** Los workflows solo tienen `on: workflow_call`. Los PR de forks necesitan
  aprobación (`all_external_contributors`), y la org no deja runners propios a repos públicos
  (`allows_public_repositories=false` en el grupo `Default`).
- **`main` protegida:** sin push directo ni force-push, y los cambios por PR.
- **Los proyectos lo fijan por SHA:** `uses: diesanper-lab/ci-comun/.github/workflows/ci-node.yml@<sha>`.
  El tag `v1` es orientativo; lo que se ejecuta es el SHA del proyecto.
- **Las acciones de terceros van fijadas por SHA** (con su versión en un comentario).

## Qué hay

| Workflow | Para qué | Etiquetas por defecto |
|---|---|---|
| `ci-node.yml` | pnpm, Node y los comandos de CI del proyecto; Chromium sin root si se pide | `["self-hosted","ci"]` |
| `ci-python.yml` | uv, y los comandos del proyecto (ruff, pytest…) | `["self-hosted","ci"]` |
| `deploy-cloudflare.yml` | build, `wrangler deploy` o `pages deploy`, salud con el SHA y `wrangler rollback` si falla | `["self-hosted","deploy"]` |
| `comprobar-despliegue.yml` | despliegue que hace una App (Vercel, Workers Builds): espera a que la salud sirva el SHA | `["self-hosted","ci"]` |
| `credenciales-gsm/` (acción) | OIDC → WIF → lee de Google Secret Manager los secretos pedidos y los deja en el entorno del job | — |

Las credenciales nunca son secretos de GitHub: en el plan Free cualquier rama de un repo privado los
lee. Se piden por WIF, que solo responde a `refs/heads/main` y a un workflow de despliegue.
