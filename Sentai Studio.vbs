Option Explicit

Dim fso, wsh, rootDir, trayScript, extraArgs, i, arg, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set wsh = CreateObject("WScript.Shell")

rootDir = fso.GetParentFolderName(WScript.ScriptFullName)
trayScript = fso.BuildPath(fso.BuildPath(rootDir, "scripts"), "sentai-tray.ps1")

extraArgs = ""
For i = 0 To WScript.Arguments.Count - 1
    arg = LCase(WScript.Arguments(i))
    If arg = "--no-open" Or arg = "-noopen" Then
        extraArgs = extraArgs & " -NoOpen"
    End If
Next

cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & trayScript & """" & extraArgs
wsh.Run cmd, 0, False
