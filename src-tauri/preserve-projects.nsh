; Tauri removes the entire app-data tree when this flag is set. It includes
; the live registry and local projects, even when the app is uninstalled silently.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
    StrCpy $DeleteAppDataCheckboxState 0
    ${If} $UpdateMode <> 1
    ${AndIf} $PassiveMode <> 1
      MessageBox MB_OK|MB_ICONINFORMATION "r3lemma keeps application data because it can contain your research projects. To remove a project, use Delete project in r3lemma." /SD IDOK
    ${EndIf}
  ${EndIf}
!macroend
