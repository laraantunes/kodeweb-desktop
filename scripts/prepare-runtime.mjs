import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const FRANKENPHP_VERSION = process.env.FRANKENPHP_VERSION || 'v1.14.1';
const KODEWEB_REPO = process.env.KODEWEB_REPO || 'laraantunes/kodeweb';
const SKIP_PHP_APP = process.argv.includes('--frankenphp-only');
const FORCE = process.argv.includes('--force');

const frankenDir = path.join(rootDir, 'bin', 'frankenphp');
const phpAppDir = path.join(rootDir, 'php-app');

async function downloadFile(url, destPath) {
  console.log(`Baixando ${url}...`);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'kodeweb-desktop-builder' },
    redirect: 'follow',
  });
  if (!res.ok) {
    throw new Error(`Falha ao baixar ${url}: HTTP ${res.status}`);
  }
  const arrayBuffer = await res.arrayBuffer();
  fs.writeFileSync(destPath, Buffer.from(arrayBuffer));
}

function extractZip(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  if (process.platform === 'win32') {
    // tar.exe (bsdtar nativo no Windows 10/11 e Windows Server) extrai .zip sem conflito de PSModulePath entre pwsh 7 e powershell 5.1
    execSync(`tar -xf "${zipPath}" -C "${destDir}"`, { stdio: 'inherit' });
  } else {
    execSync(`unzip -o "${zipPath}" -d "${destDir}"`, { stdio: 'inherit' });
  }
}

async function prepareFrankenPhp() {
  const exeName = process.platform === 'win32' ? 'frankenphp.exe' : 'frankenphp';
  const targetExe = path.join(frankenDir, exeName);

  if (!FORCE && fs.existsSync(targetExe)) {
    console.log(`FrankenPHP já presente em ${targetExe} (use --force para baixar novamente).`);
    return;
  }

  fs.rmSync(frankenDir, { recursive: true, force: true });
  fs.mkdirSync(frankenDir, { recursive: true });

  const baseUrl = `https://github.com/php/frankenphp/releases/download/${FRANKENPHP_VERSION}`;

  if (process.platform === 'win32') {
    const zipPath = path.join(rootDir, 'bin', 'frankenphp-win.zip');
    await downloadFile(`${baseUrl}/frankenphp-windows-x86_64.zip`, zipPath);
    extractZip(zipPath, frankenDir);
    fs.unlinkSync(zipPath);
  } else if (process.platform === 'linux') {
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
    await downloadFile(`${baseUrl}/frankenphp-linux-${arch}`, targetExe);
    fs.chmodSync(targetExe, 0o755);
  } else if (process.platform === 'darwin') {
    await downloadFile(`${baseUrl}/frankenphp-mac-arm64`, targetExe);
    fs.chmodSync(targetExe, 0o755);
  } else {
    throw new Error(`Plataforma não suportada: ${process.platform}`);
  }

  if (!fs.existsSync(targetExe)) {
    throw new Error(`Falha na extração: binário esperado não encontrado em ${targetExe}`);
  }

  console.log(`FrankenPHP ${FRANKENPHP_VERSION} pronto em ${frankenDir}`);
}

async function preparePhpApp() {
  if (SKIP_PHP_APP) return;

  if (!FORCE && fs.existsSync(path.join(phpAppDir, 'index.php'))) {
    console.log(`php-app já presente em ${phpAppDir} (use --force para atualizar).`);
    return;
  }

  const downloadUrl = `https://github.com/${KODEWEB_REPO}/releases/latest/download/kodeweb-release.zip`;

  fs.rmSync(phpAppDir, { recursive: true, force: true });
  fs.mkdirSync(phpAppDir, { recursive: true });

  const zipPath = path.join(rootDir, 'kodeweb-release.zip');
  await downloadFile(downloadUrl, zipPath);
  extractZip(zipPath, phpAppDir);
  fs.unlinkSync(zipPath);

  if (!fs.existsSync(path.join(phpAppDir, 'index.php'))) {
    throw new Error(`Falha na extração: index.php não encontrado em ${phpAppDir}`);
  }

  console.log(`KodeWeb IDE (latest) pronto em ${phpAppDir}`);
}

await prepareFrankenPhp();
await preparePhpApp();
