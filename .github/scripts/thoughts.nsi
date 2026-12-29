Unicode true
!include "MUI2.nsh"
!include "x64.nsh"

!define VERSION "$%THOUGHTS_VERSION%"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Thoughts"
!define WEBVIEW_KEY "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

Name "Thoughts"
OutFile "assets\thoughts_${VERSION}_windows_x64_setup.exe"
InstallDir "$PROGRAMFILES64\Thoughts"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetCompressorDictSize 32
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEPAGE_TEXT "Setup will install Thoughts ${VERSION} in Program Files.$\r$\n$\r$\nClose Thoughts and stop its background service before upgrading. Service installation is optional and requires a separate --install command."

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Thoughts requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

Section "Thoughts"
  SetShellVarContext all
  SetRegView 32
  ReadRegStr $0 HKLM "${WEBVIEW_KEY}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    InitPluginsDir
    File "/oname=$PLUGINSDIR\WebView2Setup.exe" "MicrosoftEdgeWebview2Setup.exe"
    DetailPrint "Installing Microsoft Edge WebView2 Runtime..."
    ExecWait '"$PLUGINSDIR\WebView2Setup.exe" /silent /install' $1
    ReadRegStr $0 HKLM "${WEBVIEW_KEY}" "pv"
    ${If} $0 == ""
    ${OrIf} $0 == "0.0.0.0"
      MessageBox MB_ICONSTOP "WebView2 installation failed. Check your internet connection and run setup again." /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}

  SetRegView 64
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File "thoughts.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Thoughts.lnk" "$INSTDIR\thoughts.exe"
  CreateShortcut "$DESKTOP\Thoughts.lnk" "$INSTDIR\thoughts.exe"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayName" "Thoughts"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\thoughts.exe"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext all
  SetRegView 64
  ReadRegStr $0 HKLM "SYSTEM\CurrentControlSet\Services\Thoughts" "ImagePath"
  ${If} $0 != ""
    MessageBox MB_ICONSTOP 'Remove the Thoughts service first. Run "$INSTDIR\thoughts.exe" --uninstall as administrator.' /SD IDOK
    Abort
  ${EndIf}
  ClearErrors
  Delete "$INSTDIR\thoughts.exe"
  IfErrors 0 +3
    MessageBox MB_ICONSTOP "Close Thoughts before uninstalling." /SD IDOK
    Abort
  Delete "$DESKTOP\Thoughts.lnk"
  Delete "$SMPROGRAMS\Thoughts.lnk"
  DeleteRegKey HKLM "${UNINSTALL_KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
