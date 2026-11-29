import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decidir, globARegExp, leerRutas, limpio, resumen, rutasHuerfanas, TODO_SI } from '../afectado/afectado.mjs';

const todos = { lint: 'pnpm lint', tipos: 'pnpm tsc', unitarios: 'pnpm test', build: 'pnpm build', e2e: 'pnpm e2e' };
const corre = d => Object.entries(d.jobs).filter(([, v]) => v.corre).map(([k]) => k);

test('globs: ** cruza carpetas, * no, {a,b} y patrones sin / a cualquier profundidad', () => {
  assert.ok(globARegExp('src/**').test('src/a/b.ts'));
  assert.ok(globARegExp('src/**/x.ts').test('src/x.ts'));
  assert.ok(!globARegExp('src/*.ts').test('src/a/b.ts'));
  assert.ok(globARegExp('src/*.ts').test('src/b.ts'));
  assert.ok(globARegExp('package.json').test('apps/web/package.json'));
  assert.ok(globARegExp('*.config.{js,ts}').test('vite.config.ts'));
  assert.ok(!globARegExp('*.config.{js,ts}').test('vite.config.json'));
  assert.ok(globARegExp('.github/**').test('.github/workflows/ci.yml'));
  assert.ok(!globARegExp('.github/**').test('x/.github/ci.yml'));
  assert.ok(globARegExp('docs/').test('docs/a/b.md'));
  assert.ok(!globARegExp('a.b').test('axb'), 'el punto es literal');
});

test('globs como .gitignore: un nombre sin comodines vale por la carpeta y «/» inicial ancla', () => {
  assert.ok(globARegExp('src').test('src/a.ts'));
  assert.ok(globARegExp('src').test('apps/src/a.ts'));
  assert.ok(globARegExp('/src').test('src/a/b.ts'));
  assert.ok(!globARegExp('/src').test('apps/src/a.ts'));
  assert.ok(globARegExp('/src/**').test('src/a.ts'));
  assert.ok(globARegExp('src/componentes/**').test('src/componentes/Añadir.tsx'));
  assert.ok(!globARegExp('src').test('srcx/a.ts'));
  assert.throws(() => globARegExp('src/[ab].ts'), /no admitido/);
  assert.throws(() => globARegExp('!src/**'), /no admitido/);
});

test('rutas que no casan con ningún fichero: se señalan', () => {
  assert.deepEqual(rutasHuerfanas({ e2e: ['src/**', 'e2e/**'] }, ['src/a.ts']), ['e2e: e2e/**']);
  assert.deepEqual(rutasHuerfanas({ e2e: ['src'] }, ['src/a.ts']), []);
});

test('pull_request_target no se admite', () => {
  assert.throws(() => decidir({ evento: 'pull_request_target', comandos: todos, cambiados: ['a'] }), /pull_request_target/);
});

test('el resumen no deja pasar caracteres de control (comandos de workflow)', () => {
  assert.equal(limpio('x\n::warning::y'), 'x?::warning::y');
  const d = decidir({ evento: 'pull_request', comandos: todos, cambiados: ['a\n::error::b'] });
  assert.doesNotMatch(resumen(d, ['a\n::error::b']), /\n::error::/);
});

test('main, la cola y a mano: siempre todo y la CI completa', () => {
  for (const evento of ['push', 'merge_group', 'workflow_dispatch', 'schedule']) {
    const d = decidir({ evento, comandos: todos, rutas: { e2e: ['e2e/**'] }, cambiados: ['README.md'] });
    assert.equal(d.modo, 'completa');
    assert.equal(d.todo, true);
    assert.deepEqual(corre(d), ['lint', 'tipos', 'unitarios', 'build', 'e2e']);
  }
});

test('PR en borrador: solo lint, tipos y unitarios', () => {
  const d = decidir({ evento: 'pull_request', borrador: true, comandos: todos, cambiados: ['src/a.ts'] });
  assert.equal(d.modo, 'borrador');
  assert.deepEqual(corre(d), ['lint', 'tipos', 'unitarios']);
  assert.match(d.jobs.e2e.motivo, /borrador/);
  assert.match(resumen(d, ['src/a.ts']), /Se salta: build, e2e/);
});

test('PR en borrador con borrador: false en la entrada: CI completa', () => {
  const d = decidir({ evento: 'pull_request', borrador: true, usarBorrador: false, comandos: todos, cambiados: ['src/a.ts'] });
  assert.equal(d.modo, 'completa');
  assert.deepEqual(corre(d), ['lint', 'tipos', 'unitarios', 'build', 'e2e']);
});

test('rama de lote de la cola de Eywa: todo aunque el PR esté en borrador (D58)', () => {
  const rutas = leerRutas('e2e: e2e/**');
  const d = decidir({ evento: 'pull_request', borrador: true, comandos: todos, rutas, cambiados: ['docs/x.md'], rama: 'eywa/lote-abc-1' });
  assert.equal(d.modo, 'completa');
  assert.equal(d.todo, true);
  assert.deepEqual(corre(d), ['lint', 'tipos', 'unitarios', 'build', 'e2e']);
  assert.match(d.motivo, /lote/);
});

test('una rama que solo se parece a la de lote sigue en borrador', () => {
  for (const rama of ['tarea/eywa/lote-x', 'lote-1', 'eywa/lotes']) {
    const d = decidir({ evento: 'pull_request', borrador: true, comandos: todos, cambiados: ['src/a.ts'], rama });
    assert.equal(d.modo, 'borrador', rama);
  }
});

test('PR listo: un job con rutas solo corre si cambian', () => {
  const rutas = leerRutas('e2e: src/web/** e2e/**  # la web\nbuild: src/**');
  const doc = decidir({ evento: 'pull_request', comandos: todos, rutas, cambiados: ['docs/x.md'] });
  assert.equal(doc.todo, false);
  assert.deepEqual(corre(doc), ['lint', 'tipos', 'unitarios']);
  assert.match(resumen(doc, ['docs/x.md']), /\*\*se salta\*\*/);
  const web = decidir({ evento: 'pull_request', comandos: todos, rutas, cambiados: ['src/web/App.tsx'] });
  assert.deepEqual(corre(web), ['lint', 'tipos', 'unitarios', 'build', 'e2e']);
  assert.match(web.jobs.e2e.motivo, /src\/web\/App\.tsx/);
});

test('regla conservadora: lockfile, configuración, esquema o compartido → todo', () => {
  const rutas = { e2e: ['e2e/**'], build: ['src/**'] };
  for (const f of ['pnpm-lock.yaml', 'apps/web/package.json', 'tsconfig.base.json', 'vite.config.ts', '.github/workflows/ci.yml',
    'supabase/migrations/001.sql', 'db/schema.prisma', 'uv.lock', 'pyproject.toml']) {
    const d = decidir({ evento: 'pull_request', comandos: todos, rutas, cambiados: ['docs/a.md', f] });
    assert.equal(d.todo, true, f);
    assert.deepEqual(corre(d), ['lint', 'tipos', 'unitarios', 'build', 'e2e'], f);
  }
  const libs = decidir({ evento: 'pull_request', comandos: todos, rutas, todoSi: [...TODO_SI, 'packages/shared/**'], cambiados: ['packages/shared/x.ts'] });
  assert.equal(libs.todo, true);
});

test('sin diff, diff vacío o enorme: todo', () => {
  assert.equal(decidir({ evento: 'pull_request', comandos: todos, cambiados: null }).todo, true);
  assert.equal(decidir({ evento: 'pull_request', comandos: todos, cambiados: [] }).todo, true);
  assert.equal(decidir({ evento: 'pull_request', comandos: todos, cambiados: Array.from({ length: 1001 }, (_, i) => `f${i}`) }).todo, true);
});

test('un job sin comandos no corre; comandos (v1) corre también en borrador', () => {
  const d = decidir({ evento: 'pull_request', borrador: true, comandos: { comandos: 'pnpm check' }, cambiados: ['a'] });
  assert.deepEqual(corre(d), ['comandos']);
});

test('rutas con un job que no existe: error claro', () => {
  assert.throws(() => leerRutas('deploy: x/**'), /línea no válida/);
});

// De punta a punta, como en Actions: un repo con un commit de fusión de PR.
test('en Actions: salidas y resumen desde el commit de fusión del PR', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'afectado-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  git('init', '-q', '-b', 'main');
  mkdirSync(path.join(dir, 'src')); mkdirSync(path.join(dir, 'docs'));
  writeFileSync(path.join(dir, 'src/a.ts'), '1'); git('add', '.'); git('commit', '-qm', 'base');
  mkdirSync(path.join(dir, 'web'));
  writeFileSync(path.join(dir, 'web/base.ts'), '0'); git('add', '.'); git('commit', '-qm', 'web');
  git('checkout', '-qb', 'pr'); writeFileSync(path.join(dir, 'docs/x.md'), 'x'); writeFileSync(path.join(dir, 'web/Añadir.tsx'), 'ñ');
  git('add', '.'); git('commit', '-qm', 'pr');
  git('checkout', '-q', 'main'); writeFileSync(path.join(dir, 'src/b.ts'), '2'); git('add', '.'); git('commit', '-qm', 'main avanza');
  git('merge', '-q', '--no-ff', '-m', 'fusión', 'pr');
  const out = path.join(dir, 'out'); const sum = path.join(dir, 'sum');
  writeFileSync(out, ''); writeFileSync(sum, '');
  const script = fileURLToPath(new URL('../afectado/afectado.mjs', import.meta.url));
  execFileSync('node', [script], { cwd: dir, env: { ...process.env, AFECTADO_MAIN: '1', EVENTO: 'pull_request', BORRADOR: 'false', USAR_BORRADOR: 'true',
    RUTAS: 'e2e: src/**\nbuild: web', CMD_LINT: 'x', CMD_E2E: 'y', CMD_BUILD: 'z', GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: sum } });
  const o = Object.fromEntries(readFileSync(out, 'utf8').trim().split('\n').map(l => l.split('=')));
  assert.equal(o.todo, 'false');
  assert.equal(o.lint, 'true');
  assert.equal(o.e2e, 'false', 'src/b.ts es de main, no del PR');
  assert.equal(o.build, 'true', 'web/Añadir.tsx (con tilde) casa con «web»');
  assert.equal(o.base, git('rev-parse', 'HEAD^1').trim());
  assert.match(readFileSync(sum, 'utf8'), /docs\/x\.md/);
});

const script = fileURLToPath(new URL('../afectado/afectado.mjs', import.meta.url));
const falla = env => {
  try { execFileSync('node', [script], { stdio: 'pipe', encoding: 'utf8', env: { ...process.env, AFECTADO_MAIN: '1', ...env } }); } catch (e) { return e.stdout; }
  assert.fail('tenía que fallar');
};

test('en Actions: sin ningún comando, falla', () => {
  assert.match(falla({ EVENTO: 'push' }), /ningún comando/);
});

test('en Actions: un PR de un fork en un runner propio, falla; en hosted, no', () => {
  assert.match(falla({ EVENTO: 'push', CMD_LINT: 'x', FORK: 'true', ENTORNO_RUNNER: 'self-hosted' }), /fork/);
  execFileSync('node', [script], { stdio: 'pipe', env: { ...process.env, AFECTADO_MAIN: '1', EVENTO: 'push', CMD_LINT: 'x', FORK: 'true', ENTORNO_RUNNER: 'github-hosted' } });
});

test('en Actions: una ruta que no casa con nada del repo, falla', () => {
  assert.match(falla({ EVENTO: 'push', CMD_E2E: 'x', RUTAS: 'e2e: no-existe/**' }), /no casan.*no-existe/);
});
