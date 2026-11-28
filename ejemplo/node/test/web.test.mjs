import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagina } from '../src/web.mjs';
test('pagina', () => assert.equal(pagina(1), '<p>2</p>'));
