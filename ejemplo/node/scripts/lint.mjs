// Lint de juguete: sin «console.log» en src.
import { readdirSync, readFileSync } from 'node:fs';
const malos = readdirSync('src').filter(f => readFileSync(`src/${f}`, 'utf8').includes('console.log'));
if (malos.length) { console.error(`console.log en ${malos.join(', ')}`); process.exit(1); }
console.log('lint ok');
