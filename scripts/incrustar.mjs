// Incrusta afectado/afectado.mjs en los workflows, entre «// >>> afectado.mjs» y «// <<< afectado.mjs»,
// con la sangría del marcador. Un workflow reutilizable no puede leer ficheros de su propio repo
// (el checkout es el del caller), así que el código va dentro. Con --comprobar, falla si no está al día.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WORKFLOWS = ['.github/workflows/ci-node.yml', '.github/workflows/ci-python.yml'];
const FIN = 'AFECTADO_JS';

export function incrustar(yaml, codigo) {
  const m = /^( *)\/\/ >>> afectado\.mjs.*\n[\s\S]*?^ *\/\/ <<< afectado\.mjs.*\n/m.exec(yaml);
  if (!m) throw new Error('sin marcadores // >>> afectado.mjs … // <<< afectado.mjs');
  const sangria = m[1];
  const lineas = codigo.replace(/\n$/, '').split('\n');
  if (lineas.some(l => l.trim() === FIN)) throw new Error(`afectado.mjs no puede tener una línea «${FIN}»`);
  // Dentro de run:, Actions evaluaría la expresión antes de que node vea el código.
  if (codigo.includes('${{')) throw new Error('afectado.mjs no puede contener «${{»');
  const cuerpo = lineas.map(l => (l ? sangria + l : '')).join('\n');
  const abre = m[0].split('\n')[0];
  const cierra = m[0].trimEnd().split('\n').at(-1);
  return yaml.slice(0, m.index) + `${abre}\n${cuerpo}\n${cierra}\n` + yaml.slice(m.index + m[0].length);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const codigo = readFileSync(path.join(raiz, 'afectado/afectado.mjs'), 'utf8');
  const comprobar = process.argv.includes('--comprobar');
  let mal = 0;
  for (const w of WORKFLOWS) {
    const f = path.join(raiz, w);
    const antes = readFileSync(f, 'utf8');
    const despues = incrustar(antes, codigo);
    if (antes === despues) continue;
    if (comprobar) { console.error(`${w}: afectado.mjs no está al día (node scripts/incrustar.mjs)`); mal = 1; }
    else { writeFileSync(f, despues); console.log(`${w}: incrustado`); }
  }
  process.exit(mal);
}
