!ifndef BUILD_UNINSTALLER
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customInstall
  ${If} $installMode == "CurrentUser"
    nsExec::Exec '"$SYSDIR\certutil.exe" -user -store Root "$%HEALTHLINK_DEMO_CA_THUMBPRINT%"'
    Pop $0
    ${If} $0 != "0"
      DetailPrint "Trusting the HealthLink demo CA for this Windows account"
      InitPluginsDir
      File /oname=$PLUGINSDIR\healthlink-demo-ca.cer "$%HEALTHLINK_DEMO_CA_FILE%"
      nsExec::ExecToLog '"$SYSDIR\certutil.exe" -user -addstore Root "$PLUGINSDIR\healthlink-demo-ca.cer"'
      Pop $0
      Delete "$PLUGINSDIR\healthlink-demo-ca.cer"
    ${EndIf}
    ${If} $0 != "0"
      MessageBox MB_OK|MB_ICONEXCLAMATION "Setup could not trust the HealthLink demo CA. Import the public CA for this Windows account before connecting to the demo API." /SD IDOK
    ${EndIf}
  ${Else}
    MessageBox MB_OK|MB_ICONEXCLAMATION "Install the Tailscale demo for the Windows account that runs HealthLink to import the demo CA." /SD IDOK
  ${EndIf}
!macroend
!endif
