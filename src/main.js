const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  session,
  shell,
} = require('electron');
const { autoUpdater } = require('electron-updater');
const { spawn, execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');

const APP_NAME = 'KodeWeb IDE';
const PROTOCOL_SCHEME = 'kodeweb';
const RELEASES_URL = 'https://github.com/laraantunes/kodeweb-desktop/releases/latest';

let mainWindow = null;
let frankenProcess = null;
let serverPort = null;
let serverUrl = null;
let desktopToken = null;
let isQuitting = false;
let manualUpdateCheck = false;
let isCheckingUpdate = false;

// --- Resolução de caminhos (dev vs. empacotado) ---

function getResourcesBase() {
  return app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
}

function getFrankenPhpDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'frankenphp');
  }
  return path.join(__dirname, '..', 'bin', 'frankenphp');
}

function getFrankenPhpBinary() {
  const dir = getFrankenPhpDir();
  const exe = process.platform === 'win32' ? 'frankenphp.exe' : 'frankenphp';
  return path.join(dir, exe);
}

function getPhpAppDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'php-app');
  }
  // Em desenvolvimento local, usa ../kodeweb se existir; senão usa ./php-app
  const siblingKodeWeb = path.resolve(__dirname, '..', '..', 'kodeweb');
  if (fs.existsSync(path.join(siblingKodeWeb, 'index.php'))) {
    return siblingKodeWeb;
  }
  return path.join(__dirname, '..', 'php-app');
}

function getConfigDir() {
  return path.join(getResourcesBase(), 'config');
}

function getIconPath() {
  const base = app.isPackaged
    ? path.join(process.resourcesPath, 'assets')
    : path.join(__dirname, '..', 'assets');
  if (process.platform === 'win32') {
    const ico = path.join(base, 'icon.ico');
    if (fs.existsSync(ico)) return ico;
  }
  const png = path.join(base, 'icon.png');
  return fs.existsSync(png) ? png : undefined;
}

function getDataDir() {
  const dir = path.join(app.getPath('userData'), 'data');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

// --- Persistência de estado da janela ---

function getWindowStateFile() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowState() {
  try {
    const file = getWindowStateFile();
    if (!fs.existsSync(file)) return {};
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(
      getWindowStateFile(),
      JSON.stringify({
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        isMaximized,
      }, null, 2),
      'utf8',
    );
  } catch {
    // Ignora falhas silenciosas
  }
}

// --- Arquivos e pastas recebidos do sistema ("Abrir com") e troca de workspace ---

const MAX_OPEN_BYTES = 50 * 1024 * 1024;
const launchQueue = []; // { type: 'folder' | 'file', path, name }, retirados pela IDE
const openedFiles = new Set(); // só estes podem ser lidos/gravados pela IDE fora do workspace

function fileKey(filePath) {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function queueLaunchPath(fullPath) {
  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch {
    return false;
  }
  if (!stat.isDirectory() && !stat.isFile()) return false;
  const item = {
    type: stat.isDirectory() ? 'folder' : 'file',
    path: fullPath,
    name: path.basename(fullPath) || fullPath,
  };
  if (item.type === 'file') openedFiles.add(fileKey(fullPath));
  launchQueue.push(item);
  return true;
}

function queueLaunchArgs(argv, cwd) {
  // argv[0] é o executável; em desenvolvimento, argv[1] é a pasta do app
  const args = argv.filter((arg) => !arg.startsWith('-')).slice(app.isPackaged ? 1 : 2);
  let queued = false;
  for (const arg of args) {
    if (arg.toLowerCase().startsWith(`${PROTOCOL_SCHEME}:`)) continue;
    // "D:\" chega como D:" (a barra escapa a aspa na linha de comando do Windows)
    const clean = process.platform === 'win32' ? arg.replace(/"$/, '\\') : arg;
    if (queueLaunchPath(path.resolve(cwd, clean))) queued = true;
  }
  return queued;
}

function notifyLaunch() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('kodeweb:launch');
  }
}

// Só a página da própria IDE pode usar estes canais
function handleFromIde(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    const origin = event.senderFrame ? event.senderFrame.origin : '';
    if (!serverUrl || origin !== new URL(serverUrl).origin) return null;
    return handler(...args);
  });
}

async function readOpenedFile(filePath) {
  try {
    if (!openedFiles.has(fileKey(filePath))) throw new Error('Arquivo não autorizado.');
    const { size } = await fs.promises.stat(filePath);
    if (size > MAX_OPEN_BYTES) throw new Error('O arquivo passa de 50 MB.');
    return { ok: true, data: await fs.promises.readFile(filePath) };
  } catch (err) {
    return { ok: false, error: describeFileError(err) };
  }
}

async function writeOpenedFile(filePath, content) {
  try {
    if (!openedFiles.has(fileKey(filePath))) throw new Error('Arquivo não autorizado.');
    await fs.promises.writeFile(filePath, String(content), 'utf8');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: describeFileError(err) };
  }
}

function describeFileError(err) {
  if (err.code === 'ENOENT') return 'O arquivo não existe mais.';
  if (err.code === 'EPERM' || err.code === 'EACCES') return 'Sem permissão (o arquivo pode ser somente leitura).';
  if (err.code === 'EBUSY') return 'O arquivo está em uso por outro programa.';
  return err.message || String(err);
}

async function promptSelectWorkspace() {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: 'Selecionar pasta de Workspace',
    properties: ['openDirectory'],
  });
  if (result.canceled || !result.filePaths.length) return null;

  // A IDE faz a troca: ela guarda as abas de cada workspace e avisa se algo não foi salvo
  queueLaunchPath(result.filePaths[0]);
  notifyLaunch();
  return result.filePaths[0];
}

// --- Servidor local FrankenPHP ---

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function waitForServer(url, timeoutMs = 15000, getEarlyError = null) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const early = getEarlyError && getEarlyError();
      if (early) {
        reject(early);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error('Tempo esgotado aguardando o FrankenPHP iniciar.'));
        return;
      }
      const req = http.get(
        url,
        { headers: { 'X-KodeWeb-Desktop-Token': desktopToken } },
        (res) => {
          res.resume();
          resolve();
        },
      );
      req.on('error', () => setTimeout(attempt, 200));
      req.setTimeout(1000, () => {
        req.destroy();
        setTimeout(attempt, 200);
      });
    };
    attempt();
  });
}

function prepareWindowsPhpIni(frankenDir) {
  const templatePath = path.join(getConfigDir(), 'php-win.ini');
  const runtimeDir = path.join(app.getPath('userData'), 'runtime');
  if (!fs.existsSync(runtimeDir)) {
    fs.mkdirSync(runtimeDir, { recursive: true });
  }
  const extDir = path.join(frankenDir, 'ext').replace(/\\/g, '/');
  let content = fs.readFileSync(templatePath, 'utf8');
  content = content.replace(/^extension_dir\s*=.*$/m, `extension_dir = "${extDir}"`);
  const iniOut = path.join(runtimeDir, 'php.ini');
  fs.writeFileSync(iniOut, content, 'utf8');
  return runtimeDir;
}

async function startFrankenPhp() {
  const binary = getFrankenPhpBinary();
  if (!fs.existsSync(binary)) {
    throw new Error(
      `Binário do FrankenPHP não encontrado em:\n${binary}\n\nExecute "npm run prepare:runtime" para baixar o runtime.`,
    );
  }

  const phpAppDir = getPhpAppDir();
  if (!fs.existsSync(path.join(phpAppDir, 'index.php'))) {
    throw new Error(`Código do KodeWeb IDE não encontrado em:\n${phpAppDir}`);
  }

  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(binary, 0o755);
    } catch {
      // Pode já estar executável em volume somente leitura
    }
  }

  serverPort = await findFreePort();
  serverUrl = `http://127.0.0.1:${serverPort}/`;
  desktopToken = crypto.randomBytes(32).toString('hex');

  const dataDir = getDataDir();
  const frankenDir = getFrankenPhpDir();
  const caddyfile = path.join(getConfigDir(), 'Caddyfile');
  const logFile = path.join(app.getPath('userData'), 'frankenphp.log');
  const logStream = fs.createWriteStream(logFile, { flags: 'a' });

  const env = {
    ...process.env,
    KODEWEB_PORT: String(serverPort),
    KODEWEB_ROOT: phpAppDir.replace(/\\/g, '/'),
    KODEWEB_DESKTOP: '1',
    KODEWEB_DESKTOP_TOKEN: desktopToken,
    KODEWEB_DATA_DIR: dataDir,
    KODEWEB_WORKSPACE_PATH: os.homedir(),
    XDG_DATA_HOME: path.join(app.getPath('userData'), 'caddy-data'),
    XDG_CONFIG_HOME: path.join(app.getPath('userData'), 'caddy-config'),
  };

  if (process.platform === 'win32') {
    env.PHPRC = prepareWindowsPhpIni(frankenDir);
  }

  logStream.write(`\n--- [${new Date().toISOString()}] Starting FrankenPHP on port ${serverPort} ---\n`);

  frankenProcess = spawn(binary, ['run', '--config', caddyfile], {
    cwd: frankenDir,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  frankenProcess.stdout.pipe(logStream);
  frankenProcess.stderr.pipe(logStream);

  let earlyExitError = null;
  let lastStderr = '';
  frankenProcess.stderr.on('data', (chunk) => {
    lastStderr = (lastStderr + chunk.toString()).slice(-1200);
  });
  frankenProcess.on('exit', (code, signal) => {
    logStream.write(`--- FrankenPHP exited (code=${code}, signal=${signal}) ---\n`);
    if (!isQuitting) {
      earlyExitError = new Error(
        `FrankenPHP encerrou inesperadamente (código ${code ?? signal}).${lastStderr ? `\n\n${lastStderr.trim()}` : ''}`,
      );
    }
    frankenProcess = null;
  });

  // Injeta o token secreto apenas nas requisições feitas pelo Electron para o servidor local
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: [`http://127.0.0.1:${serverPort}/*`] },
    (details, callback) => {
      details.requestHeaders['X-KodeWeb-Desktop-Token'] = desktopToken;
      callback({ requestHeaders: details.requestHeaders });
    },
  );

  await waitForServer(serverUrl, 15000, () => earlyExitError);
  if (earlyExitError) throw earlyExitError;
}

// O terminal interativo do KodeWeb roda num processo PHP separado (fora da árvore do
// FrankenPHP no Windows, via Start-Process). O PHP grava o PID em data/terminal_server.pid;
// ao sair, encerramos esse processo para não deixar a porta do terminal ocupada nem travar
// arquivos da instalação durante uma atualização.
function stopTerminalServer() {
  const pidFile = path.join(getDataDir(), 'terminal_server.pid');
  let pid = 0;
  try {
    pid = parseInt(fs.readFileSync(pidFile, 'utf8').trim(), 10);
  } catch {
    return;
  }
  try {
    fs.unlinkSync(pidFile);
  } catch {
    // Ignora
  }
  if (!Number.isInteger(pid) || pid <= 0) return;

  // Confere que o PID ainda é o nosso servidor (o sistema pode ter reaproveitado o número)
  try {
    if (process.platform === 'win32') {
      const exe = execSync(
        `powershell.exe -NoProfile -NonInteractive -Command "(Get-Process -Id ${pid} -ErrorAction Stop).Path"`,
        { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 },
      ).trim().toLowerCase();
      // php.exe ao lado do FrankenPHP, ou o pty-server.exe (ConPTY) do plugin, desde o KodeWeb 3.14
      const ptyServer = path.join(getPhpAppDir(), 'plugins', 'interactive_terminal', 'pty-server.exe').toLowerCase();
      if (!exe.startsWith(getFrankenPhpDir().toLowerCase()) && exe !== ptyServer) return;
      execSync(`taskkill /pid ${pid} /T /F`, { stdio: 'ignore', windowsHide: true });
    } else {
      const cmd = execSync(`ps -p ${pid} -o command=`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      if (!cmd.includes('interactive_terminal')) return;
      process.kill(pid, 'SIGTERM');
    }
  } catch {
    // Processo já encerrado
  }
}

function stopFrankenPhp() {
  stopTerminalServer();
  if (!frankenProcess) return;
  const proc = frankenProcess;
  frankenProcess = null;

  try {
    if (process.platform === 'win32' && proc.pid) {
      execSync(`taskkill /pid ${proc.pid} /T /F`, { stdio: 'ignore', windowsHide: true });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    try {
      proc.kill();
    } catch {
      // Já encerrado
    }
  }
}

// --- Janela principal e menu ---

function createMainWindow() {
  const saved = loadWindowState();
  const iconPath = getIconPath();

  const win = new BrowserWindow({
    width: saved.width || 1360,
    height: saved.height || 860,
    minWidth: 720,
    minHeight: 520,
    x: typeof saved.x === 'number' ? saved.x : undefined,
    y: typeof saved.y === 'number' ? saved.y : undefined,
    title: APP_NAME,
    icon: iconPath,
    backgroundColor: '#0b0114',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  if (saved.isMaximized) {
    win.maximize();
  }

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show();
      win.focus();
    }
  });

  win.on('close', () => saveWindowState(win));

  // Sem isto o Electron cancela o fechamento em silêncio quando há algo não salvo
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      title: APP_NAME,
      message: 'Há alterações não salvas.',
      detail: 'Se continuar, elas serão perdidas.',
      buttons: ['Voltar para a IDE', 'Continuar sem salvar'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (choice === 1) event.preventDefault();
    else isQuitting = false;
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  // Links externos abrem no navegador padrão do sistema
  win.webContents.setWindowOpenHandler(({ url: rawUrl }) => {
    if (!rawUrl || rawUrl === 'about:blank') return { action: 'allow' };
    try {
      const parsed = new URL(rawUrl);
      if (parsed.hostname === '127.0.0.1' && Number(parsed.port) === serverPort) {
        return { action: 'allow' };
      }
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        shell.openExternal(rawUrl);
      }
    } catch {
      // Ignora URL inválida
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, rawUrl) => {
    if (!rawUrl || rawUrl.startsWith('file:')) return;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.hostname === '127.0.0.1' && Number(parsed.port) === serverPort) {
        return;
      }
      event.preventDefault();
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        shell.openExternal(rawUrl);
      }
    } catch {
      // Ignora URL inválida
    }
  });

  mainWindow = win;
  win.loadFile(path.join(__dirname, 'loading.html'));
  return win;
}

function setupApplicationMenu() {
  const isMac = process.platform === 'darwin';

  // Menu pensado para IDE: sem Ctrl+W e sem Ctrl+R para não conflitar com atalhos do editor
  const template = [
    ...(isMac
      ? [
          {
            label: APP_NAME,
            submenu: [
              { role: 'about', label: `Sobre o ${APP_NAME}` },
              { type: 'separator' },
              { role: 'hide', label: 'Ocultar' },
              { role: 'hideOthers', label: 'Ocultar outros' },
              { role: 'unhide', label: 'Mostrar tudo' },
              { type: 'separator' },
              { role: 'quit', label: 'Sair' },
            ],
          },
        ]
      : []),
    {
      label: 'Arquivo',
      submenu: [
        {
          label: 'Abrir Pasta de Workspace...',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => promptSelectWorkspace(),
        },
        {
          label: 'Abrir Pasta de Dados do App',
          click: () => shell.openPath(app.getPath('userData')),
        },
        { type: 'separator' },
        { role: 'quit', label: 'Sair' },
      ],
    },
    {
      label: 'Editar',
      submenu: [
        { role: 'undo', label: 'Desfazer' },
        { role: 'redo', label: 'Refazer' },
        { type: 'separator' },
        { role: 'cut', label: 'Recortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Colar' },
        { role: 'selectAll', label: 'Selecionar tudo' },
      ],
    },
    {
      label: 'Visualizar',
      submenu: [
        {
          label: 'Recarregar IDE',
          accelerator: 'F5',
          click: () => mainWindow && mainWindow.webContents.reload(),
        },
        {
          label: 'Forçar Recarregamento',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => mainWindow && mainWindow.webContents.reloadIgnoringCache(),
        },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Zoom padrão' },
        { role: 'zoomIn', label: 'Aumentar zoom' },
        { role: 'zoomOut', label: 'Diminuir zoom' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Tela cheia' },
        { type: 'separator' },
        { role: 'toggleDevTools', label: 'Ferramentas do desenvolvedor' },
      ],
    },
    {
      label: 'Ajuda',
      submenu: [
        {
          label: 'Verificar Atualizações...',
          click: () => checkForUpdates(true),
        },
        {
          label: 'Página de Releases no GitHub',
          click: () => shell.openExternal(RELEASES_URL),
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --- Atualização automática (electron-updater) ---

function setupAutoUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', async (info) => {
    isCheckingUpdate = false;
    const wasManual = manualUpdateCheck;
    manualUpdateCheck = false;

    const { response } = await dialog.showMessageBox(mainWindow || undefined, {
      type: 'info',
      title: 'Atualização disponível',
      message: `Uma nova versão do ${APP_NAME} (v${info.version}) está disponível.`,
      detail: process.platform === 'darwin'
        ? 'No macOS, baixe o instalador atualizado na página de releases do GitHub.'
        : 'Deseja baixar e instalar a atualização agora?',
      buttons: process.platform === 'darwin'
        ? ['Abrir página de download', 'Agora não']
        : ['Baixar e instalar', 'Agora não'],
      defaultId: 0,
      cancelId: 1,
    });

    if (response === 0) {
      if (process.platform === 'darwin') {
        shell.openExternal(RELEASES_URL);
      } else {
        autoUpdater.downloadUpdate().catch((err) => {
          if (wasManual) {
            dialog.showErrorBox('Erro ao baixar atualização', err.message || String(err));
          }
        });
      }
    }
  });

  autoUpdater.on('update-not-available', () => {
    isCheckingUpdate = false;
    if (manualUpdateCheck) {
      manualUpdateCheck = false;
      dialog.showMessageBox(mainWindow || undefined, {
        type: 'info',
        title: 'Sem atualizações',
        message: `Você já está usando a versão mais recente do ${APP_NAME} (v${app.getVersion()}).`,
      });
    }
  });

  autoUpdater.on('download-progress', (progress) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(Math.max(0, Math.min(1, (progress.percent || 0) / 100)));
    }
  });

  autoUpdater.on('update-downloaded', async (info) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(-1);
    }
    const { response } = await dialog.showMessageBox(mainWindow || undefined, {
      type: 'info',
      title: 'Atualização pronta',
      message: `A versão v${info.version} foi baixada.`,
      detail: `Deseja reiniciar o ${APP_NAME} agora para concluir a instalação?`,
      buttons: ['Reiniciar e instalar', 'Instalar ao fechar'],
      defaultId: 0,
      cancelId: 1,
    });

    if (response === 0) {
      isQuitting = true;
      stopFrankenPhp();
      autoUpdater.quitAndInstall();
    }
  });

  autoUpdater.on('error', async (err) => {
    isCheckingUpdate = false;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(-1);
    }
    if (manualUpdateCheck) {
      manualUpdateCheck = false;
      const { response } = await dialog.showMessageBox(mainWindow || undefined, {
        type: 'warning',
        title: 'Erro ao verificar atualizações',
        message: 'Não foi possível verificar atualizações automaticamente.',
        detail: err && err.message ? err.message : String(err),
        buttons: ['Abrir Releases no GitHub', 'Fechar'],
        defaultId: 1,
        cancelId: 1,
      });
      if (response === 0) {
        shell.openExternal(RELEASES_URL);
      }
    }
  });
}

async function checkForUpdates(manual = false) {
  if (!app.isPackaged) {
    if (manual) {
      await dialog.showMessageBox(mainWindow || undefined, {
        type: 'info',
        title: 'Modo de desenvolvimento',
        message: 'A verificação automática de atualizações só funciona no aplicativo empacotado/instalado.',
      });
    }
    return;
  }

  if (isCheckingUpdate) return;
  isCheckingUpdate = true;
  manualUpdateCheck = manual;

  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    isCheckingUpdate = false;
    if (manual) {
      manualUpdateCheck = false;
      dialog.showErrorBox('Erro ao verificar atualizações', err.message || String(err));
    }
  }
}

// --- Ciclo de vida ---

app.setAppUserModelId('dev.laralabs.kodeweb');
app.setAsDefaultProtocolClient(PROTOCOL_SCHEME);

ipcMain.handle('kodeweb:select-workspace', () => promptSelectWorkspace());
ipcMain.handle('kodeweb:check-updates', () => checkForUpdates(true));
handleFromIde('kodeweb:take-launch', () => launchQueue.shift() || null);
handleFromIde('kodeweb:read-file', readOpenedFile);
handleFromIde('kodeweb:write-file', writeOpenedFile);

// O argv de 'second-instance' pode vir reordenado pelo Chromium; o original vai em additionalData
const gotTheLock = app.requestSingleInstanceLock({ argv: process.argv, cwd: process.cwd() });

if (!gotTheLock) {
  app.quit();
} else {
  queueLaunchArgs(process.argv, process.cwd());

  app.on('second-instance', (_event, argv, cwd, data) => {
    const launch = data && Array.isArray(data.argv) ? data : { argv, cwd };
    if (queueLaunchArgs(launch.argv, launch.cwd)) notifyLaunch();
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    setupApplicationMenu();
    setupAutoUpdater();
    const win = createMainWindow();

    try {
      await startFrankenPhp();
      if (!win.isDestroyed()) {
        win.loadURL(serverUrl);
      }
      if (app.isPackaged) {
        setTimeout(() => checkForUpdates(false), 5000);
      }
    } catch (err) {
      if (!win.isDestroyed()) {
        win.loadFile(path.join(__dirname, 'loading.html'), {
          query: { error: err.message || String(err) },
        });
      }
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 && serverUrl) {
        const w = createMainWindow();
        w.loadURL(serverUrl);
      }
    });
  });
}

app.on('before-quit', () => {
  isQuitting = true;
});

// Só depois que as janelas fecharam: fechar ainda pode ser cancelado por algo não salvo
app.on('will-quit', () => stopFrankenPhp());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || isQuitting) {
    stopFrankenPhp();
    app.quit();
  }
});
