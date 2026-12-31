' Lance le veilleur d'icône sans aucune fenêtre de console.
' wscript.exe est un binaire GUI signé par Microsoft : WshShell.Run(..., 0, False)
' passe SW_HIDE (0) directement à Windows, évitant le flash de Terminal sur l'alias Store pwsh.exe.
Dim sh, cmd
Set sh = CreateObject("WScript.Shell")
cmd = """" & WScript.Arguments(0) & """ -NoProfile -NonInteractive -WindowStyle Hidden -File """ & WScript.Arguments(1) & """ -Ico """ & WScript.Arguments(2) & """"
If WScript.Arguments.Count > 4 Then cmd = cmd & " -IcoInline """ & WScript.Arguments(3) & """ -Reglage """ & WScript.Arguments(4) & """"
If WScript.Arguments.Count > 6 Then cmd = cmd & " -Node """ & WScript.Arguments(5) & """ -Identite """ & WScript.Arguments(6) & """"
sh.Run cmd, 0, False
