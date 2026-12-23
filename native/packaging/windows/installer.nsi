Unicode True
Name "NTK API Tester"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\NTK API Tester"
RequestExecutionLevel user
ShowInstDetails show
Page directory
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Section "NTK API Tester"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File "/oname=NTK API Tester.exe" "${APPFILE}"
  WriteUninstaller "$INSTDIR\Uninstall NTK API Tester.exe"
  CreateDirectory "$SMPROGRAMS\NTK API Tester"
  CreateShortCut "$SMPROGRAMS\NTK API Tester\NTK API Tester.lnk" "$INSTDIR\NTK API Tester.exe"
  CreateShortCut "$SMPROGRAMS\NTK API Tester\Uninstall.lnk" "$INSTDIR\Uninstall NTK API Tester.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\NTKApiTester" "DisplayName" "NTK API Tester"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\NTKApiTester" "UninstallString" '"$INSTDIR\Uninstall NTK API Tester.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\NTKApiTester" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\NTKApiTester" "DisplayVersion" "0.2.0"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\NTKApiTester" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\NTKApiTester" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\NTK API Tester\NTK API Tester.lnk"
  Delete "$SMPROGRAMS\NTK API Tester\Uninstall.lnk"
  RMDir "$SMPROGRAMS\NTK API Tester"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\NTKApiTester"
  Delete "$INSTDIR\NTK API Tester.exe"
  Delete "$INSTDIR\Uninstall NTK API Tester.exe"
  RMDir "$INSTDIR"
  ; Project databases and encrypted credentials are intentionally preserved.
SectionEnd
