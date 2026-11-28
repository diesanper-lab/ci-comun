// Build de juguete con caché: si .cache-ejemplo ya tiene el resultado (lo trae la caché del build de
// ci-comun), lo dice. Así el run enseña si la caché acertó.
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { pagina } from '../src/web.mjs';
const html = pagina(41);
const cache = '.cache-ejemplo/index.html';
console.log(existsSync(cache) && readFileSync(cache, 'utf8') === html ? 'caché del build: acierto' : 'caché del build: fallo (se construye)');
mkdirSync('.cache-ejemplo', { recursive: true }); writeFileSync(cache, html);
mkdirSync('dist', { recursive: true }); writeFileSync('dist/index.html', html);
