// afectado: decide qué jobs de CI corren según el evento, el borrador y las rutas cambiadas.
//
// Fuente única. Va incrustado en ci-node.yml y ci-python.yml (scripts/incrustar.mjs) y lo usa
// también la acción afectado/action.yml. Sin dependencias: solo node: y git.
//
// Regla conservadora: si no se puede saber qué cambió, o cambia algo compartido (lockfile,
// configuración, esquema, librerías comunes), corre todo. En main, la cola y a mano, siempre todo.

/** Los jobs que conoce ci-comun, en el orden en que se enseñan. */
export const JOBS = ['lint', 'tipos', 'unitarios', 'build', 'e2e', 'comandos'];

/** Lo que solo corre con la CI completa (PR listo, main o la cola), nunca en borrador. */
export const SOLO_COMPLETA = new Set(['build', 'e2e']);

/** Lo que obliga a correr todo si cambia. Patrones sin «/» valen a cualquier profundidad. */
export const TODO_SI = [
  'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'uv.lock', 'poetry.lock', 'requirements*.txt',
  'package.json', 'pnpm-workspace.yaml', 'pyproject.toml', '.npmrc', '.nvmrc', '.node-version',
  '.python-version', 'tsconfig*.json', '*.config.{js,cjs,mjs,ts,cts,mts}', '.github/**',
  '**/migrations/**', '**/schema.{sql,prisma,graphql}', '*.config.json', 'turbo.json', 'nx.json',
  'Dockerfile*',
];

/** Más de esto, todo: un diff así no es «un PR pequeño» y listar rutas no ahorra nada. */
export const MAX_CAMBIADOS = 1000;

/**
 * Glob a RegExp: `**` cualquier cosa (también «/»), `*` y `?` sin «/», `{a,b}` alternativas.
 * Como en .gitignore: sin «/» (salvo uno final) vale a cualquier profundidad, una «/» inicial ancla
 * a la raíz, y un nombre sin comodines vale también por la carpeta entera (`src` = `src/**`).
 * `[…]` y `!` no se admiten: fallan, para que un patrón mal entendido no salte un job en silencio.
 */
export function globARegExp(glob) {
  let g = glob.trim().replace(/^\.\//, '');
  if (/[[\]!]/.test(g)) throw new Error(`glob no admitido «${glob}»: sin [ ] ni ! (usa {a,b})`);
  const anclado = g.startsWith('/');
  g = g.replace(/^\/+/, '');
  const carpeta = !/[*?{]/.test(g) && !g.endsWith('/');
  if (!anclado && !g.replace(/\/$/, '').includes('/')) g = `**/${g}`;
  if (g.endsWith('/')) g += '**';
  let re = '';
  let llaves = 0;
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        // «**/» también vale por cero carpetas.
        if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') { llaves++; re += '(?:'; }
    else if (c === '}' && llaves) { llaves--; re += ')'; }
    else if (c === ',' && llaves) re += '|';
    else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(carpeta ? `^${re}(?:/.*)?$` : `^${re}$`);
}

/** Patrones de una entrada: separados por espacios o líneas; «#» empieza un comentario. */
export function patrones(texto) {
  return String(texto ?? '').split('\n').map(l => l.replace(/#.*/, '')).join(' ').split(/\s+/).filter(Boolean);
}

/** `rutas`: líneas «job: glob glob…». Un job sin línea corre con cualquier cambio. */
export function leerRutas(texto) {
  const rutas = {};
  for (const linea of String(texto ?? '').split('\n')) {
    const l = linea.replace(/#.*/, '').trim();
    if (!l) continue;
    const m = /^([a-z0-9]+)\s*:\s*(.*)$/.exec(l);
    if (!m || !JOBS.includes(m[1])) throw new Error(`rutas: línea no válida «${l}» (job: glob…; jobs: ${JOBS.join(', ')})`);
    rutas[m[1]] = [...(rutas[m[1]] ?? []), ...patrones(m[2])];
  }
  return rutas;
}

const coincide = (ficheros, globs) => {
  const res = globs.map(globARegExp);
  return ficheros.find(f => res.some(r => r.test(f))) ?? null;
};

/**
 * La decisión, sin efectos. `cambiados` es null si no se pudo calcular el diff.
 * @returns {{ modo: 'borrador'|'completa', todo: boolean, motivo: string,
 *   jobs: Record<string, { corre: boolean, motivo: string }> }}
 */
/** Ramas de lote de la cola de Eywa (D58): se prueban en un PR en borrador, pero son la prueba de integración. */
export const RAMA_LOTE = /^eywa\/lote-/;

export function decidir({ evento, borrador = false, usarBorrador = true, comandos = {}, rutas = {}, todoSi = TODO_SI, cambiados = null, rama = '' }) {
  if (evento === 'pull_request_target') throw new Error('ci-comun no admite pull_request_target: el checkout no es el commit de fusión del PR');
  const enPr = evento === 'pull_request';
  const lote = enPr && RAMA_LOTE.test(String(rama));
  const modo = enPr && borrador && usarBorrador && !lote ? 'borrador' : 'completa';
  let todo = true;
  let motivo;
  if (!enPr) motivo = `evento ${evento}: main, la cola o a mano corren siempre todo`;
  else if (lote) motivo = `rama de lote de la cola de Eywa (${rama}): todo, aunque el PR esté en borrador`;
  else if (cambiados === null) motivo = 'no se pudo calcular el diff del PR: todo, por si acaso';
  else if (!cambiados.length) motivo = 'el PR no cambia ficheros: todo, por si acaso';
  else if (cambiados.length > MAX_CAMBIADOS) motivo = `${cambiados.length} ficheros cambiados (más de ${MAX_CAMBIADOS}): todo`;
  else {
    const compartido = coincide(cambiados, todoSi);
    if (compartido) motivo = `cambia ${compartido} (compartido): todo`;
    else { todo = false; motivo = `${cambiados.length} ${cambiados.length === 1 ? 'fichero cambiado' : 'ficheros cambiados'}: solo lo afectado`; }
  }
  const jobs = {};
  for (const job of JOBS) {
    if (!String(comandos[job] ?? '').trim()) { jobs[job] = { corre: false, motivo: 'sin comandos' }; continue; }
    if (modo === 'borrador' && SOLO_COMPLETA.has(job)) { jobs[job] = { corre: false, motivo: 'PR en borrador: corre al marcarlo listo' }; continue; }
    if (todo || !rutas[job]) { jobs[job] = { corre: true, motivo: todo ? 'todo' : 'sin rutas propias: cualquier cambio le afecta' }; continue; }
    const f = coincide(cambiados, rutas[job]);
    jobs[job] = f ? { corre: true, motivo: `le afecta ${f}` } : { corre: false, motivo: `ningún cambio en sus rutas (${rutas[job].join(' ')})` };
  }
  return { modo, todo, motivo, jobs };
}

/** Sin caracteres de control: un nombre de fichero no puede meter comandos de workflow (`::…`). */
export const limpio = s => String(s).replace(/[\u0000-\u001f\u007f]/g, '?');

/** El resumen del run: qué corre, qué se salta y por qué. */
export function resumen(d, cambiados) {
  const filas = JOBS.filter(j => d.jobs[j].motivo !== 'sin comandos')
    .map(j => `| ${j} | ${d.jobs[j].corre ? 'corre' : '**se salta**'} | ${limpio(d.jobs[j].motivo)} |`);
  const saltados = JOBS.filter(j => !d.jobs[j].corre && d.jobs[j].motivo !== 'sin comandos');
  return [
    `### ci-comun: ${d.modo === 'borrador' ? 'PR en borrador (solo lo rápido)' : 'CI completa'}${d.todo ? '' : ', solo lo afectado'}`,
    '',
    limpio(d.motivo),
    '',
    '| Job | | Por qué |', '|---|---|---|', ...filas,
    '',
    saltados.length ? `Se salta: ${saltados.join(', ')}.` : 'No se salta nada.',
    d.modo === 'borrador' ? '\nLa CI completa corre al marcar el PR como listo (ready_for_review), y siempre en main y en la cola.' : '',
    cambiados?.length && !d.todo ? `\n<details><summary>${cambiados.length} ficheros cambiados</summary>\n\n${cambiados.slice(0, 200).map(f => `- \`${limpio(f)}\``).join('\n')}${cambiados.length > 200 ? '\n- …' : ''}\n</details>` : '',
  ].join('\n');
}

/** Globs de `rutas` que no casan con ningún fichero del repo ni del diff: erratas o rutas relativas a `directorio`. */
export function rutasHuerfanas(rutas, ficheros) {
  const malas = [];
  for (const [job, globs] of Object.entries(rutas)) {
    for (const g of globs) if (!ficheros.some(f => globARegExp(g).test(f))) malas.push(`${job}: ${g}`);
  }
  return malas;
}

/** Rutas de git sin comillas (core.quotePath) y separadas por NUL: valen tildes y espacios. */
const gitRutas = (execFileSync, args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args, '-z'], { encoding: 'utf8', maxBuffer: 64 << 20 })
  .split('\0').filter(Boolean);

// --- En Actions (AFECTADO_MAIN=1): lee el entorno, calcula el diff y escribe salidas y resumen. ---
async function main() {
  const { execFileSync } = await import('node:child_process');
  const { appendFileSync } = await import('node:fs');
  const env = process.env;
  // El código de un fork no corre en un runner propio: dejaría estado (store de pnpm, cachés de uv
  // y herramientas) que luego reusan main y los despliegues.
  if (env.FORK === 'true' && env.ENTORNO_RUNNER !== 'github-hosted') throw new Error('ci-comun: un PR de un fork no corre en runners propios (usa runs-on de GitHub hosted)');
  const comandos = Object.fromEntries(JOBS.map(j => [j, env[`CMD_${j.toUpperCase()}`] ?? '']));
  if (JOBS.every(j => !String(comandos[j]).trim())) throw new Error('ci-comun: ningún comando (lint, tipos, unitarios, build, e2e o comandos)');
  const rutas = leerRutas(env.RUTAS);
  let cambiados = null;
  let base = '';
  if (env.EVENTO === 'pull_request') {
    // El checkout de un PR es su commit de fusión: HEAD^1 es la base y el diff, lo que el PR trae.
    try {
      base = execFileSync('git', ['rev-parse', 'HEAD^1'], { encoding: 'utf8' }).trim();
      cambiados = gitRutas(execFileSync, ['diff', '--name-only', '--no-renames', base, 'HEAD']);
    } catch (e) {
      console.log(`::warning::No se pudo calcular el diff del PR (${limpio(String(e.message).split('\n')[0])}): corre todo`);
      base = '';
    }
  }
  if (Object.keys(rutas).length) {
    const malas = rutasHuerfanas(rutas, [...gitRutas(execFileSync, ['ls-files']), ...(cambiados ?? [])]);
    if (malas.length) throw new Error(`rutas que no casan con ningún fichero del repo (son desde la raíz del repo, no desde directorio): ${malas.map(limpio).join('; ')}`);
  }
  const todoSi = [...(env.TODO_SI?.trim() ? patrones(env.TODO_SI) : TODO_SI), ...patrones(env.COMPARTIDO)];
  const d = decidir({
    evento: env.EVENTO, borrador: env.BORRADOR === 'true', usarBorrador: env.USAR_BORRADOR !== 'false',
    comandos, rutas, todoSi, cambiados, rama: env.RAMA_PR,
  });
  const out = [`modo=${d.modo}`, `todo=${d.todo}`, `base=${d.todo ? '' : base}`, ...JOBS.map(j => `${j}=${d.jobs[j].corre}`)];
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, out.join('\n') + '\n');
  const md = resumen(d, cambiados);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, md + '\n');
  console.log(md);
}

if (process.env.AFECTADO_MAIN === '1') main().catch(e => { console.log(`::error::${limpio(e.message)}`); process.exit(1); });
