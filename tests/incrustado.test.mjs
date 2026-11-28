import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { incrustar, WORKFLOWS } from '../scripts/incrustar.mjs';

const codigo = readFileSync(new URL('../afectado/afectado.mjs', import.meta.url), 'utf8');

test('los workflows llevan afectado.mjs al día (node scripts/incrustar.mjs)', () => {
  for (const w of WORKFLOWS) {
    const yaml = readFileSync(new URL(`../${w}`, import.meta.url), 'utf8');
    assert.equal(incrustar(yaml, codigo), yaml, w);
  }
});

test('las acciones de terceros van fijadas por SHA', () => {
  for (const w of [...WORKFLOWS, '.github/workflows/deploy-cloudflare.yml', '.github/workflows/prueba.yml', 'credenciales-gsm/action.yml']) {
    const yaml = readFileSync(new URL(`../${w}`, import.meta.url), 'utf8');
    for (const [, ref] of yaml.replace(/^\s*#.*$/gm, '').matchAll(/uses:\s*([^\s#]+)/g)) {
      if (ref.startsWith('./')) continue;
      assert.match(ref, /@[0-9a-f]{40}$/, `${w}: ${ref}`);
    }
  }
});

test('incrustar no admite «${{» en el código (Actions lo evaluaría)', () => {
  const yaml = readFileSync(new URL(`../${WORKFLOWS[0]}`, import.meta.url), 'utf8');
  assert.throws(() => incrustar(yaml, 'const x = `${{ secrets.X }}`;'), /\$\{\{/);
});

test('un comando que lee stdin no se come los siguientes', () => {
  for (const w of WORKFLOWS) {
    const yaml = readFileSync(new URL(`../${w}`, import.meta.url), 'utf8');
    const m = /run: &correr \|\n((?: {10}.*\n)+)/.exec(yaml);
    assert.ok(m, w);
    const run = m[1].replace(/^ {10}/gm, '');
    const out = execFileSync('bash', ['-c', run], { encoding: 'utf8', env: { ...process.env, COMANDOS: 'cat >/dev/null\necho SEGUNDO' } });
    assert.match(out, /SEGUNDO/, w);
  }
});

test('sin hosts ni secretos en los workflows', () => {
  for (const w of [...WORKFLOWS, 'afectado/action.yml']) {
    const yaml = readFileSync(new URL(`../${w}`, import.meta.url), 'utf8');
    assert.doesNotMatch(yaml, /secrets\./, w);
    assert.doesNotMatch(yaml, /https?:\/\/(?!github\.com)/, w);
  }
});
