// Unitarios de lo afectado, como haría `vitest --changed $CI_BASE`: con CI_ALCANCE=afectado, solo
// los tests cuyo fuente (o ellos mismos) está en CI_CAMBIADOS; con todo, todos.
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const todos = readdirSync('test').filter(f => f.endsWith('.test.mjs'));
let elegidos = todos;
if (process.env.CI_ALCANCE === 'afectado' && process.env.CI_CAMBIADOS) {
  const cambiados = readFileSync(process.env.CI_CAMBIADOS, 'utf8').split('\n').filter(Boolean);
  elegidos = todos.filter(t => { const base = t.replace('.test.mjs', ''); return cambiados.some(c => c.endsWith(`src/${base}.mjs`) || c.endsWith(`test/${t}`)); });
}
console.log(`alcance ${process.env.CI_ALCANCE ?? 'local'}: ${elegidos.length}/${todos.length} ficheros de test (${elegidos.join(', ') || 'ninguno'})`);
if (elegidos.length) execFileSync(process.execPath, ['--test', ...elegidos.map(t => `test/${t}`)], { stdio: 'inherit' });
