Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = dir
portableExe = dir & "\release\Umbrella-Island-Portable.exe"
If fso.FileExists(portableExe) Then
  shell.Run """" & portableExe & """", 0, False
Else
  shell.Run """" & dir & "\Start-Island.bat""", 1, False
End If
