import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suma } from '../src/suma.mjs';
test('suma', () => assert.equal(suma(2, 3), 5));
test('suma con negativos', () => assert.equal(suma(-2, 3), 1));
