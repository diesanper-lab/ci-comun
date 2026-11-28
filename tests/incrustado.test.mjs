import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test('sin hosts ni secretos en los workflows', () => {
  for (const w of WORKFLOWS) {
    const yaml = readFileSync(new URL(`../${w}`, import.meta.url), 'utf8');
    assert.doesNotMatch(yaml, /secrets\./, w);
    assert.doesNotMatch(yaml, /https?:\/\/(?!github\.com)/, w);
  }
});
