import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
test('el build sirve la página', () => assert.match(readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8'), /<p>/));
