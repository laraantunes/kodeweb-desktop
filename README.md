# KodeWeb IDE Desktop

Aplicativo desktop standalone e multiplataforma (**Windows**, **Linux** e **macOS**) para o [KodeWeb IDE](https://github.com/laraantunes/kodeweb), empacotado com **Electron** + **FrankenPHP** embutido. Não exige instalação prévia de PHP, Apache, XAMPP ou Docker.

## Download

Baixe a versão mais recente na página oficial de releases:

👉 **[Baixar a última versão (Latest Release)](https://github.com/laraantunes/kodeweb-desktop/releases/latest)**

### Qual arquivo escolher?

| Sistema Operacional | Arquivo na Release | Observação |
| :--- | :--- | :--- |
| **Windows** (64-bit) | `KodeWeb.IDE.Setup.*.exe` | Instalador completo — cria atalhos no Menu Iniciar e na Área de Trabalho e suporta atualização automática. |
| **Linux** (Ubuntu / Debian / Mint) | `kodeweb-desktop_*_amd64.deb` | Instala o aplicativo automaticamente no menu do sistema. |
| **Linux** (outras distros) | `KodeWeb.IDE-*.AppImage` | Executável portátil (não precisa instalar) e suporta atualização automática. |
| **macOS** (Apple Silicon — M1/M2/M3/M4) | `KodeWeb.IDE-*-arm64.dmg` | Arraste o app para a pasta **Aplicativos**. |

> **Nota:** Os demais arquivos presentes na release (`*.yml`, `*.blockmap` e `*-arm64-mac.zip`) são metadados usados pelo atualizador automático interno — você **não** precisa baixá-los manualmente.

---

## Instruções para a primeira execução

Como o **KodeWeb IDE Desktop** é um projeto gratuito e os instaladores ainda não possuem assinatura digital paga, o Windows e o macOS podem exibir um aviso padrão de segurança na primeira vez que você abrir o arquivo. Esse procedimento só precisa ser feito **uma única vez**:

### Windows (SmartScreen)
1. Execute o arquivo `.exe` baixado.
2. Caso apareça a tela azul *"O Windows protegeu o computador"*, clique em **Mais informações**.
3. Clique em **Executar assim mesmo** e siga o instalador normalmente.
4. Após instalado, o **KodeWeb IDE** ficará disponível no Menu Iniciar e abrirá normalmente sem novos avisos.

### macOS (Gatekeeper)
1. Abra o arquivo `.dmg` e arraste o **KodeWeb IDE** para a pasta **Aplicativos**.
2. Ao abrir pela primeira vez, se o macOS avisar que o aplicativo é de um desenvolvedor não identificado:
   - Feche o aviso e abra **Ajustes do Sistema → Privacidade e Segurança**.
   - Role até a seção **Segurança** e clique em **Abrir Mesmo Assim** ao lado de *KodeWeb IDE*.
3. Confirme com sua senha ou Touch ID. Nas próximas vezes o aplicativo abrirá diretamente.

### Linux
- **Ubuntu / Debian / Mint (`.deb`):** dê dois cliques no arquivo ou instale pelo terminal:
  ```bash
  sudo apt install ./kodeweb-desktop_*_amd64.deb
  ```
- **AppImage:** dê permissão de execução ao arquivo antes de abrir:
  ```bash
  chmod +x KodeWeb.IDE-*.AppImage
  ./KodeWeb.IDE-*.AppImage
  ```

---

## Como funciona

- Ao abrir, o Electron sobe uma instância local do **FrankenPHP** escutando exclusivamente em `127.0.0.1:<porta-livre>`.
- Um token aleatório por execução (`X-KodeWeb-Desktop-Token`) garante que apenas a janela do aplicativo acesse o servidor local, dispensando tela de instalação/login.
- Dados persistentes (configurações, conexões criptografadas, chave `.key`, sessões e histórico de workspaces) ficam salvos em `userData/data`, fora da pasta de instalação — nada se perde ao atualizar.
- Pelo menu **Arquivo → Abrir Pasta de Workspace...** (`Ctrl+Shift+O` / `Cmd+Shift+O`), você pode trocar rapidamente a pasta aberta na IDE.
- **"Abrir com" do Windows:** o instalador põe o KodeWeb IDE no menu **Abrir com** dos tipos de arquivo que a IDE abre (sem virar o programa padrão) e o item **Abrir com KodeWeb IDE** no clique direito das pastas (no Windows 11, em **Mostrar mais opções**). Arquivos de dentro do workspace abrem como abas normais; os de fora abrem como arquivo local, e `Ctrl+S` grava no próprio arquivo. A pasta vira o workspace.
- **Atualizações automáticas:** o app verifica novas versões ao abrir e também pode ser verificado manualmente pelo menu **Ajuda → Verificar Atualizações...** ou pelo botão **Buscar Atualizações** na aba **Sobre** das Opções da IDE.

---

## Desenvolvimento local

```bash
npm install
npm run prepare:runtime -- --frankenphp-only
npm run icons
npm start
```

> Em desenvolvimento, se a pasta irmã `../kodeweb` existir, o aplicativo a utiliza automaticamente como raiz do PHP.

### Versões

A versão do desktop segue a do KodeWeb IDE embutido, com o sufixo `-desktop`:

- Cada release do KodeWeb (`vX.Y.Z`) dispara automaticamente a release `vX.Y.Z-desktop` deste repositório.
- Correções só do desktop, sem nova versão do KodeWeb, saem como `vX.Y.Z-desktop.1`, `vX.Y.Z-desktop.2`… (empurre a tag já com o sufixo).
- Release manual (`workflow_dispatch`) sem sufixo recebe `-desktop` automaticamente.

Assim as tags nunca colidem com as do KodeWeb, e o atualizador automático sempre enxerga a versão nova como maior.

### Gerar instalador localmente

```bash
npm run prepare:runtime
npm run dist:win    # ou dist:linux / dist:mac
```
