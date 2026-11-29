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
| `ci-node.yml` | pnpm y Node: lint, tipos, unitarios, build y e2e, con lo afectado, borrador, fallar pronto y caché (v2) | `["self-hosted","ci"]` |
| `ci-python.yml` | uv: lo mismo para Python (ruff, mypy, pytest…), con la caché de uv | `["self-hosted","ci"]` |
| `deploy-cloudflare.yml` | build, `wrangler deploy` o `pages deploy`, salud con el SHA y `wrangler rollback` si falla | `["self-hosted","deploy"]` |
| `comprobar-despliegue.yml` | despliegue que hace una App (Vercel, Workers Builds): espera a que la salud sirva el SHA | `["self-hosted","ci"]` |
| `afectado/` (acción) | la decisión de qué corre, para un `ci.yml` propio que no use los de arriba | — |
| `credenciales-gsm/` (acción) | OIDC → WIF → lee de Google Secret Manager los secretos pedidos y los deja en el entorno del job | — |

Las credenciales nunca son secretos de GitHub: en el plan Free cualquier rama de un repo privado los
lee. Se piden por WIF, que solo responde a `refs/heads/main` y a un workflow de despliegue.

## v2: gastar menos sin perder calidad

Lo que entra en main pasa siempre la batería completa; lo que se recorta son los pasos intermedios.

| Cuándo | Qué corre |
|---|---|
| PR en **borrador** (sin la cola de Eywa; ver abajo) | lint, tipos y unitarios de lo afectado (objetivo < 3 min) |
| PR **listo** (`ready_for_review`) | todo lo afectado; e2e solo si lint y tipos pasan |
| `push` a main, `merge_group`, a mano, programado | **todo**, siempre |

- **Lo afectado** sale del diff del PR (su commit de fusión: `HEAD^1..HEAD`). Un job con línea en
  `rutas` (`e2e: src/** e2e/**`) solo corre si cambia algo de ahí; uno sin línea corre con cualquier
  cambio. Regla conservadora: si cambia un lockfile, `package.json`, `pyproject.toml`, `tsconfig*`,
  `*.config.*`, `.github/**`, migraciones, un esquema o lo que diga `compartido` (librerías comunes),
  corre todo; también si no se puede calcular el diff o pasa de 1000 ficheros. El resumen del run
  enseña qué corrió, qué se saltó y por qué.
- Los comandos ven `CI_ALCANCE` (`afectado`|`todo`), `CI_BASE` (la base del PR, vacía si va todo) y
  `CI_CAMBIADOS` (fichero con las rutas). Unitarios de lo afectado con Vitest:
  `pnpm exec vitest run --passWithNoTests ${CI_BASE:+--changed $CI_BASE}`; con pytest, `pytest-testmon` o lo que lea
  `CI_CAMBIADOS`.
- **Borrador** (de momento **solo para proyectos sin la cola de Eywa**): el caller tiene que pedir
  `ready_for_review` en `pull_request.types`. Con `borrador: false` se desactiva, y es lo que tiene
  que poner un proyecto que publique por la cola de Eywa. Motivo, comprobado en el PR #2: tras
  `gh pr ready`, GitHub conserva en el resumen de checks de la cabeza los del run en borrador junto
  a los del run nuevo (no se deduplican por nombre). Un `resultado` del borrador en verde puede dar la
  cabeza por buena unos segundos antes de que empiece la CI completa, y un run del borrador
  cancelado deja un check en rojo en esa cabeza. Se quita esta limitación cuando la cola de Eywa
  deduplique los checks y espere al run posterior al `ready` (en `ideas.md` de Eywa).
  **Desde el 2026-11-29** (eywa #447, §131 B) la cola resuelve esto con el *job puerta* de la política
  de publicación (`resultado`, o `<job del caller> / resultado`): solo cuenta su run más reciente y en
  SUCCESS. Un proyecto de la cola puede pasar a `borrador: true` **cuando tenga la puerta puesta**.
  Las ramas de lote de la cola (`eywa/lote-*`, D58) corren siempre la CI completa, aunque su PR esté en borrador.
- **Caché**, con clave por sistema, glibc, Node y lockfile: el store de pnpm y Chromium por la caché
  de Actions solo en GitHub hosted (`cache: auto`; en un runner propio ya se quedan en la máquina y
  bajarlos costaría más de lo que ahorran), la de uv igual, y `cache-build` (`.next/cache`,
  `node_modules/.vite`…, rutas desde la raíz del repo) en todos, porque el checkout la borra.
- **Concurrencia** por PR, carpeta, versión y runner: un push nuevo cancela la CI vieja del PR.
  Fuera de un PR el grupo es el commit: en main no se cancela ni se encola nada.
- **Seguridad:** un PR de un fork no corre en runners propios (dejaría estado en la máquina que luego
  reusan main y los despliegues) y `pull_request_target` no se admite.
- **Rutas:** globs desde la raíz del repo, como en `.gitignore` (`src` vale por la carpeta, `/x` ancla
  a la raíz, `{a,b}` alternativas; sin `[ ]` ni `!`). Un glob que no casa con ningún fichero del
  repo hace fallar `afectado`: así una errata no salta un job en silencio.
- El job final es **`resultado`**: verde solo si lo que tocaba correr está en verde, y en rojo si el
  run se cancela. En borrador se llama `resultado (borrador)`, así que un check requerido
  `resultado` nunca lo cumple un run de borrador. El workflow da `modo` y `todo` como salidas.
- `comandos` (v1) sigue valiendo: un job con todo, en todos los modos, sin optimizar.

Uso mínimo:

```yaml
on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
  push:
    branches: [main]
jobs:
  ci:
    uses: diesanper-lab/ci-comun/.github/workflows/ci-node.yml@<sha>
    with:
      lint: pnpm lint
      tipos: pnpm typecheck
      unitarios: pnpm exec vitest run --passWithNoTests ${CI_BASE:+--changed $CI_BASE}
      build: pnpm build
      e2e: pnpm test:e2e
      chromium: true
      rutas: |
        e2e: src/** e2e/**
```

## Desarrollo

- La lógica de «afectado» vive en `afectado/afectado.mjs` y va incrustada en `ci-node.yml` y
  `ci-python.yml` (un workflow reutilizable no puede leer ficheros de su repo): tras cambiarla,
  `node scripts/incrustar.mjs`.
- Tests: `node --test 'tests/*.test.mjs'`. La CI (`prueba.yml`, en GitHub hosted) pasa los tests,
  comprueba el incrustado y actionlint, y corre los ejemplos de `ejemplo/node` y `ejemplo/python`
  con los workflows de la propia revisión.
