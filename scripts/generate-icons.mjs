import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pngToIco from 'png-to-ico';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const assetsDir = path.join(rootDir, 'assets');
const buildDir = path.join(rootDir, 'build');

fs.mkdirSync(assetsDir, { recursive: true });
fs.mkdirSync(buildDir, { recursive: true });

const srcPng = path.join(assetsDir, 'icon.png');
if (!fs.existsSync(srcPng)) {
  throw new Error(`Ícone base não encontrado em ${srcPng}`);
}

const icoBuffer = await pngToIco(srcPng);
fs.writeFileSync(path.join(assetsDir, 'icon.ico'), icoBuffer);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuffer);
fs.copyFileSync(srcPng, path.join(buildDir, 'icon.png'));

console.log('Ícones gerados com sucesso em assets/ e build/.');
