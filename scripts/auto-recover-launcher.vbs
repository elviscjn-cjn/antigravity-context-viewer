' Silently launch the Windows event-driven auto-recover watcher without flashing a console window.
' Usage:
'   wscript.exe //B //Nologo "scripts\auto-recover-launcher.vbs" [--node "<path-to-node.exe>"] [--path "<path-to-app.asar>"] [--no-notify]
Option Explicit

Dim fso, shell, scriptDir, jsPath, nodeExe, extraArgs, i, arg, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
jsPath = scriptDir & "\auto-recover-watcher.js"
nodeExe = ""
extraArgs = ""

Function QuoteArg(val)
  QuoteArg = """" & Replace(CStr(val), """", """""") & """"
End Function

i = 0
Do While i < WScript.Arguments.Count
  arg = WScript.Arguments(i)
  If LCase(arg) = "--node" And (i + 1) < WScript.Arguments.Count Then
    nodeExe = WScript.Arguments(i + 1)
    i = i + 2
  Else
    extraArgs = extraArgs & " " & QuoteArg(arg)
    i = i + 1
  End If
Loop

If nodeExe = "" Or Not fso.FileExists(nodeExe) Then
  nodeExe = "node.exe"
End If

cmd = QuoteArg(nodeExe) & " " & QuoteArg(jsPath) & extraArgs
shell.Run cmd, 0, False
