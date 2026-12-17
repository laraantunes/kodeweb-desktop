; "Abrir com" do Windows: registra o app para arquivos e pastas sem virar o programa padrão.
; (fileAssociations do electron-builder grava o padrão de cada extensão, por isso não é usado.)
; SHELL_CONTEXT = HKCU ou HKLM, conforme a instalação (só para mim / todos os usuários).

!define KW_PROGID "${APP_PACKAGE_NAME}.file"
!define KW_PROGID_KEY "Software\Classes\${KW_PROGID}"
!define KW_APP_KEY "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
!define KW_DIR_KEY "Software\Classes\Directory\shell\${APP_PACKAGE_NAME}"
!define KW_DIR_BG_KEY "Software\Classes\Directory\Background\shell\${APP_PACKAGE_NAME}"

; Mesma lista do file_handlers em manifest.json do kodeweb
!macro KW_EACH_EXT ACTION
  !insertmacro ${ACTION} "txt"
  !insertmacro ${ACTION} "log"
  !insertmacro ${ACTION} "env"
  !insertmacro ${ACTION} "ini"
  !insertmacro ${ACTION} "conf"
  !insertmacro ${ACTION} "htaccess"
  !insertmacro ${ACTION} "diff"
  !insertmacro ${ACTION} "patch"
  !insertmacro ${ACTION} "sh"
  !insertmacro ${ACTION} "bat"
  !insertmacro ${ACTION} "ps1"
  !insertmacro ${ACTION} "py"
  !insertmacro ${ACTION} "rb"
  !insertmacro ${ACTION} "go"
  !insertmacro ${ACTION} "rs"
  !insertmacro ${ACTION} "c"
  !insertmacro ${ACTION} "cpp"
  !insertmacro ${ACTION} "h"
  !insertmacro ${ACTION} "java"
  !insertmacro ${ACTION} "cs"
  !insertmacro ${ACTION} "php"
  !insertmacro ${ACTION} "js"
  !insertmacro ${ACTION} "mjs"
  !insertmacro ${ACTION} "cjs"
  !insertmacro ${ACTION} "jsx"
  !insertmacro ${ACTION} "ts"
  !insertmacro ${ACTION} "tsx"
  !insertmacro ${ACTION} "css"
  !insertmacro ${ACTION} "scss"
  !insertmacro ${ACTION} "less"
  !insertmacro ${ACTION} "html"
  !insertmacro ${ACTION} "htm"
  !insertmacro ${ACTION} "json"
  !insertmacro ${ACTION} "sql"
  !insertmacro ${ACTION} "md"
  !insertmacro ${ACTION} "markdown"
  !insertmacro ${ACTION} "xml"
  !insertmacro ${ACTION} "yml"
  !insertmacro ${ACTION} "yaml"
  !insertmacro ${ACTION} "csv"
  !insertmacro ${ACTION} "svg"
  !insertmacro ${ACTION} "png"
  !insertmacro ${ACTION} "jpg"
  !insertmacro ${ACTION} "jpeg"
  !insertmacro ${ACTION} "gif"
  !insertmacro ${ACTION} "webp"
  !insertmacro ${ACTION} "ico"
  !insertmacro ${ACTION} "bmp"
  !insertmacro ${ACTION} "pdf"
!macroend

; OpenWithProgids é o que põe o app no menu "Abrir com"; o valor padrão de .ext não é tocado
!macro KW_ADD_EXT EXT
  WriteRegStr SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${KW_PROGID}" ""
  WriteRegStr SHELL_CONTEXT "${KW_APP_KEY}\SupportedTypes" ".${EXT}" ""
!macroend

; Só o nosso valor: a chave é compartilhada com outros programas, e o /ifempty do NSIS
; ignora valores (só olha subchaves), então apagaria os deles junto
!macro KW_REMOVE_EXT EXT
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${KW_PROGID}"
!macroend

!macro KW_OPEN_COMMAND KEY
  WriteRegStr SHELL_CONTEXT "${KEY}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "${KEY}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

!macro KW_FOLDER_VERB KEY ARG
  WriteRegStr SHELL_CONTEXT "${KEY}" "" "Abrir com ${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "${KEY}" "Icon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "${KEY}\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "${ARG}"'
!macroend

; Avisa o Windows que as associações mudaram
!macro KW_REFRESH_SHELL
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)"
!macroend

!macro customInstall
  WriteRegStr SHELL_CONTEXT "${KW_APP_KEY}" "FriendlyAppName" "${PRODUCT_NAME}"
  !insertmacro KW_OPEN_COMMAND "${KW_APP_KEY}"
  WriteRegStr SHELL_CONTEXT "${KW_PROGID_KEY}" "" "Arquivo do ${PRODUCT_NAME}"
  !insertmacro KW_OPEN_COMMAND "${KW_PROGID_KEY}"
  !insertmacro KW_EACH_EXT KW_ADD_EXT
  !insertmacro KW_FOLDER_VERB "${KW_DIR_KEY}" "%1"
  !insertmacro KW_FOLDER_VERB "${KW_DIR_BG_KEY}" "%V"
  !insertmacro KW_REFRESH_SHELL
!macroend

!macro customUnInstall
  !insertmacro KW_EACH_EXT KW_REMOVE_EXT
  DeleteRegKey SHELL_CONTEXT "${KW_PROGID_KEY}"
  DeleteRegKey SHELL_CONTEXT "${KW_APP_KEY}"
  DeleteRegKey SHELL_CONTEXT "${KW_DIR_KEY}"
  DeleteRegKey SHELL_CONTEXT "${KW_DIR_BG_KEY}"
  !insertmacro KW_REFRESH_SHELL
!macroend
