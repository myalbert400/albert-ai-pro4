#define MyAppName "Albert AI Pro"
#define MyAppVersion "4.0.0 RC63"
[Setup]
AppId={{6D6F8F47-7D5C-4E90-9E10-ABCD12340063}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
DefaultDirName={localappdata}\Programs\Albert AI Pro
DefaultGroupName=Albert AI Pro
PrivilegesRequired=lowest
OutputDir=installer-output
OutputBaseFilename=AlbertAIPro-4.0.0-RC63-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
[Files]
Source: "*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: ".env,node_modules\*,.git\*,installer-output\*,*.zip"
[Icons]
Name: "{group}\Albert AI Pro"; Filename: "{app}\start-windows.cmd"; WorkingDir: "{app}"
[Run]
Filename: "{app}\setup-windows.cmd"; Description: "Install dependencies and verify"; Flags: postinstall waituntilterminated
