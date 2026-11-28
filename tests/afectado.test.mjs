import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decidir, globARegExp, leerRutas, resumen, TODO_SI } from '../afectado/afectado.mjs';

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
  git('checkout', '-qb', 'pr'); writeFileSync(path.join(dir, 'docs/x.md'), 'x'); git('add', '.'); git('commit', '-qm', 'pr');
  git('checkout', '-q', 'main'); writeFileSync(path.join(dir, 'src/b.ts'), '2'); git('add', '.'); git('commit', '-qm', 'main avanza');
  git('merge', '-q', '--no-ff', '-m', 'fusión', 'pr');
  const out = path.join(dir, 'out'); const sum = path.join(dir, 'sum');
  writeFileSync(out, ''); writeFileSync(sum, '');
  const script = fileURLToPath(new URL('../afectado/afectado.mjs', import.meta.url));
  execFileSync('node', [script], { cwd: dir, env: { ...process.env, AFECTADO_MAIN: '1', EVENTO: 'pull_request', BORRADOR: 'false', USAR_BORRADOR: 'true',
    RUTAS: 'e2e: src/**', CMD_LINT: 'x', CMD_E2E: 'y', GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: sum } });
  const o = Object.fromEntries(readFileSync(out, 'utf8').trim().split('\n').map(l => l.split('=')));
  assert.equal(o.todo, 'false');
  assert.equal(o.lint, 'true');
  assert.equal(o.e2e, 'false', 'src/b.ts es de main, no del PR');
  assert.equal(o.base, git('rev-parse', 'HEAD^1').trim());
  assert.match(readFileSync(sum, 'utf8'), /docs\/x\.md/);
});

test('en Actions: sin ningún comando, falla', () => {
  const script = fileURLToPath(new URL('../afectado/afectado.mjs', import.meta.url));
  assert.throws(() => execFileSync('node', [script], { stdio: 'pipe', env: { ...process.env, AFECTADO_MAIN: '1', EVENTO: 'push' } }));
});
