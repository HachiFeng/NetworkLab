; ============================================================================
;  网络实训平台-客户端.iss —— 客户端（Electron 桌面端）安装包
;  项目：《网络互联设备配置》课程 AI 实训平台
;  产物：installer\out\网络实训平台-<版本>-Setup.exe
;        installer\out\网络实训平台-大赛专用-<版本>-Setup.exe
;
;  编译方式（唯一推荐路径）：node tools/build_client_installer.js normal|contest
;    该脚本会先做四件事，再调 ISCC：
;      1) 生成构建水印戳（构建时间 + 构建哈希）；
;      2) 按版本生成「许可协议.txt」与「LICENSE」（版权持有人按版本区分）；
;      3) 用 electron-builder --dir 产出客户端程序目录；
;      4) 以 /D 传入 AppVersion / Edition / ClientSrcDir / Owner / WatermarkStamp。
;    直接手工 ISCC 本文件也能过，走下面的 #ifndef 兜底。
;
;  ── 向导页面（共 8 页，顺序与参考图一致）──────────────────────────────
;    ① 欢迎        ② 许可协议    ③ 安装位置    ④ 开始菜单文件夹
;    ⑤ 附加任务    ⑥ 准备安装    ⑦ 正在安装    ⑧ 完成
;
;  ── 关键设计决策 ──────────────────────────────────────────────────
;   1) 默认装 {localappdata}\Programs\<名>，PrivilegesRequired=lowest。
;      理由：用户要求「符合 Windows 规范」且「不强制管理员权限」。二者在同一条路径上
;      无法同时满足（Program Files 必然要提权），故按后者取 Windows 对「仅当前用户安装」
;      的标准位置 —— 这也是 VS Code 用户版、Chrome 用户版的做法。
;      高级用户仍可用命令行 /ALLUSERS 覆盖（PrivilegesRequiredOverridesAllowed=commandline）。
;   2) 客户端数据目录有两处，卸载时区别对待（见 [Code]）：
;      · {app}\data\                         —— 首选，装到用户目录时可写，放 model-config.json
;      · {localappdata}\network-trainer\data\ —— 装到只读位置时的自动降级目录
;      两者都可能存着学生配的 API Key，属用户资产 → 交互式卸载询问，静默卸载一律保留。
;      · {userappdata}\{#AppName}\            —— Electron 的窗口位置/首启标记，非用户资产，
;        卸载一律清理。
;   3) 隐藏水印：标识串只进「产物」不进「用户机器」——
;      · 安装包本体 → VersionInfoComments / VersionInfoCompany
;      · 客户端 exe → 由 electron-builder 的 win.legalTrademarks 写入
;      · 客户端内部 → assets/watermark.js 与打包后的 package.json
;      界面上零痕迹；卸载后本机不留任何水印残留。
;   4) 用 tasklist 检测进程占用，替代 AppMutex —— 客户端不创建命名互斥体，
;      AppMutex 指向一个永不存在的名字等于没做检测。
; ============================================================================

#ifndef AppVersion
  #include "version.iss"
#endif

#ifndef AppVerNum
  #define AppVerNum AppVersion + ".0"
#endif

#ifndef Edition
  #define Edition "normal"
#endif

; ---- 版本相关（普通版 / 大赛专用版）----
#ifndef AppName
  #if Edition == "contest"
    #define AppName "网络实训平台（大赛专用）"
  #else
    #define AppName "网络实训平台"
  #endif
#endif

; DirName = 安装目录名，用**英文**。中文路径在部分工具链里会被转码搞坏
; （日志、脚本、第三方集成、甚至某些防病毒产品的路径规则）。
; 用户每天看到的软件名、快捷方式、开始菜单文件夹仍然是中文 ——
; 也就是「看得见的用中文，看不见的路径用英文」。
#ifndef DirName
  #if Edition == "contest"
    #define DirName "NetworkLab-Contest"
  #else
    #define DirName "NetworkLab"
  #endif
#endif

#ifndef AppExeName
  #define AppExeName AppName + ".exe"
#endif

; 版权持有人：大赛专用版不出现个人姓名（该版本的匿名要求）
#ifndef Owner
  #if Edition == "contest"
    #define Owner "本项目作者"
  #else
    #define Owner "HachiFeng"
  #endif
#endif

; 安装包 AppId：两版必须不同，否则 Windows 会把它们当成同一个软件
#ifndef AppIdGuid
  #if Edition == "contest"
    #define AppIdGuid "{{CA42220B-EE22-C94B-9810-1FC98BB0F79D}"
  #else
    #define AppIdGuid "{{B5770505-5C94-ABAB-2527-ACDABE476A17}"
  #endif
#endif

#ifndef OutputBase
  #if Edition == "contest"
    #define OutputBase "网络实训平台-大赛专用-" + AppVersion + "-Setup"
  #else
    #define OutputBase "网络实训平台-" + AppVersion + "-Setup"
  #endif
#endif

; 发布用英文产物名（仅普通版 Release 上传时由构建方显式指定）。
; 本地构建仍走上面的中文名 OutputBase —— 两者互不影响。
; 用法：ISCC -dArtifactBase=NetworkLab-<版本>-Setup
#ifndef ArtifactBase
  #define ArtifactBase OutputBase
#endif

; 客户端程序目录：由 electron-builder --dir 产出（在项目外的 .nl-build 下）
#ifndef ClientSrcDir
  #define ClientSrcDir "..\..\.nl-build\" + Edition + "\win-unpacked"
#endif

#ifndef ProjectRoot
  #define ProjectRoot ".."
#endif

; 许可协议与 LICENSE：必须由构建脚本按版本生成（版权人普通版=HachiFeng、大赛版=本项目作者）。
; 这里刻意**不做**回退到仓库里那份含姓名的 LICENSE —— 否则手工编译大赛版就会把姓名带出去。
#ifndef LicenseFileSrc
  #if !FileExists(AddBackslash(SourcePath) + "build\许可协议.txt")
    #error 缺少 installer\build\许可协议.txt。请改用：node tools/build_client_installer.js normal|contest
  #endif
  #define LicenseFileSrc AddBackslash(SourcePath) + "build\许可协议.txt"
#endif

#ifndef LicenseCopySrc
  #if !FileExists(AddBackslash(SourcePath) + "build\LICENSE")
    #error 缺少 installer\build\LICENSE。请改用：node tools/build_client_installer.js normal|contest
  #endif
  #define LicenseCopySrc AddBackslash(SourcePath) + "build\LICENSE"
#endif

; 隐藏水印统一标识串（默认值 = assets/watermark.js 里的稳定标识）
#ifndef WatermarkStamp
  #define WatermarkStamp "NetworkLab::NL-WM-0D747DEEEDE700FC@github.com/HachiFeng/network-lab-release"
#endif

[Setup]
AppId={#AppIdGuid}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#Owner}
AppPublisherURL=https://github.com/HachiFeng/network-lab-release
AppSupportURL=https://github.com/HachiFeng/network-lab-release/issues
AppUpdatesURL=https://github.com/HachiFeng/network-lab-release/releases

; ---- 隐藏水印：只进产物元数据，界面上看不到 ----
VersionInfoVersion={#AppVerNum}
VersionInfoCompany={#Owner}
VersionInfoDescription={#AppName} 安装程序
VersionInfoProductName={#AppName}
VersionInfoProductVersion={#AppVersion}
VersionInfoCopyright=Copyright (C) 2026 {#Owner}
; 注意：Inno Setup 没有 VersionInfoComments / VersionInfoInternalName 这两个指令，
; 想往文件属性里塞自定义字段是塞不进去的。水印改走下面 [Files] 里的 dontcopy 内嵌资源。

; ---- 安装位置：见文件头决策 1) ----
DefaultDirName={localappdata}\Programs\{#DirName}
DisableDirPage=no
DefaultGroupName={#AppName}
DisableProgramGroupPage=no
AllowNoIcons=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=commandline
UsePreviousAppDir=yes
UsePreviousGroup=yes

; ---- 向导页面：显式打开许可协议页，其余保持默认顺序 ----
LicenseFile={#LicenseFileSrc}
DisableWelcomePage=no
ShowLanguageDialog=no
WizardStyle=modern
WizardSizePercent=110

; ---- 产物 ----
OutputDir=out
OutputBaseFilename={#ArtifactBase}
SetupIconFile={#ProjectRoot}\网络排障陪练\assets\app.ico
UninstallDisplayName={#AppName} {#AppVersion}
UninstallDisplayIcon={app}\{#AppExeName}
CreateUninstallRegKey=yes

; ---- 压缩：客户端含 Chromium，必须用最高压缩比 ----
; 注意：Inno Setup 7 已废弃 LZMAUseSeparateProcess，写了会 warning，不要再加。
Compression=lzma2/ultra64
SolidCompression=yes

; ---- 平台 ----
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
CloseApplications=yes
RestartApplications=no

; ---- 可选：代码签名（当前无证书，故整段注释掉。拿到证书后取消注释并填写） ----
; SignTool=signtool sign /sha1 {#CertSha1} /fd sha256 /tr http://timestamp.digicert.com /td sha256 $f
; SignedUninstaller=yes

[Languages]
Name: "chinesesimplified"; MessagesFile: "Languages\ChineseSimplified.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
chinesesimplified.TaskStartMenu=创建开始菜单快捷方式(&S)
english.TaskStartMenu=Create a &Start Menu shortcut
chinesesimplified.TaskAutoStart=开机时自动启动(&A)
english.TaskAutoStart=Start &automatically when Windows starts
chinesesimplified.AutoStartHint=开机自启可随时在「设置 - 通用」里关闭
english.AutoStartHint=You can turn this off later in Settings

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: checkedonce
Name: "startmenuicon"; Description: "{cm:TaskStartMenu}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: checkedonce
Name: "autostart"; Description: "{cm:TaskAutoStart}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
; 客户端程序目录（含 exe、resources\app.asar 等）
Source: "{#ClientSrcDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
; 许可协议全文（按版本生成，大赛专用版不含个人姓名）
Source: "{#LicenseCopySrc}"; DestDir: "{app}"; DestName: "LICENSE"; Flags: ignoreversion
; ---- 隐藏水印 ----
; dontcopy = 编进安装包本体、但**永不写到用户磁盘**。
; 于是它满足「植入安装包 + 对用户不可见 + 卸载后本机无残留」三条，
; 同时任何一份流出的安装包都能用它反查出构建身份（innoextract / 7-Zip 可直接解出）。
Source: "build\watermark.stamp.json"; Flags: dontcopy skipifsourcedoesntexist

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\{#AppExeName}"; Comment: "启动{#AppName}"; Tasks: startmenuicon
Name: "{group}\{cm:UninstallProgram,{#AppName}}"; Filename: "{uninstallexe}"; IconFilename: "{app}\{#AppExeName}"; Tasks: startmenuicon
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\{#AppExeName}"; Tasks: desktopicon

[Registry]
; 开机自启（仅在用户勾选该任务时写入；卸载时一并清除）
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "{#AppName}"; ValueData: """{app}\{#AppExeName}"""; Flags: uninsdeletevalue; Tasks: autostart

[Run]
Filename: "{app}\{#AppExeName}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; 只清 Inno 自己装的东西之外、确定属于本程序且非用户资产的残留。
; 用户数据目录（可能含 API Key）**故意不写在这里** —— [UninstallDelete] 是无条件执行的，
; 一旦写进去就必然连学生的 API Key 一起删掉，没有商量余地。真正的策略在 [Code] 里。
Type: filesandordirs; Name: "{userappdata}\{#AppName}"

[Code]
const
  { 客户端可能出现的两处用户数据目录 }
  FALLBACK_DIR_NAME = 'network-trainer';

{ 简易日志：写入安装日志，便于事后排查 }
procedure LogLine(const S: String);
begin
  Log('[' + '{#AppName}' + '] ' + S);
end;

{ 判断目标程序是否正在运行。
  为什么不用 AppMutex：客户端不创建任何命名互斥体，
  AppMutex 检测一个不存在的名字永远返回"没在跑"，等于没做检测。
  改用 tasklist 查进程；只看输出里有没有 ".exe"，
  不做中文进程名比对 —— tasklist 输出走的是控制台代码页，
  中文字符可能被转码搞坏，而 ".exe" 这 4 个 ASCII 字节一定完整。 }
function IsAppRunning: Boolean;
var
  ResultCode: Integer;
  TmpFile: String;
  Lines: TStringList;
begin
  Result := False;
  TmpFile := ExpandConstant('{tmp}\nrlab_tasklist.txt');
  if Exec(ExpandConstant('{cmd}'),
          '/C tasklist /FI "IMAGENAME eq {#AppExeName}" /NH /FO CSV > "' + TmpFile + '"',
          '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
  begin
    Lines := TStringList.Create;
    try
      if FileExists(TmpFile) then
      begin
        Lines.LoadFromFile(TmpFile);
        Result := Pos('.exe', Lines.Text) > 0;
      end;
    finally
      Lines.Free;
    end;
  end;
end;

{ 安装前拦一道：程序在跑就提示先关闭，避免覆盖文件失败 }
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if IsAppRunning then
    Result := '{#AppName} 正在运行，安装程序无法覆盖其程序文件。' + #13#10 +
              '请先关闭「{#AppName}」窗口，再点「下一步」继续。';
end;

{ 收集本机可能存在的用户数据目录（只返回真实存在的） }
procedure CollectDataDirs(Dirs: TStringList);
var
  P: String;
begin
  P := ExpandConstant('{app}\data');
  if DirExists(P) then Dirs.Add(P);

  P := ExpandConstant('{localappdata}\' + FALLBACK_DIR_NAME + '\data');
  if DirExists(P) and (CompareText(P, ExpandConstant('{app}\data')) <> 0) then Dirs.Add(P);
end;

{ 卸载：用户数据默认保留；交互式询问，静默卸载一律保留。
  原则：宁可留垃圾，不可误删资产（API Key 是学生自己配的，重装后不想再配一遍）。 }
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Dirs: TStringList;
  I: Integer;
  Msg: String;
begin
  if CurUninstallStep <> usUninstall then Exit;

  Dirs := TStringList.Create;
  try
    CollectDataDirs(Dirs);
    if Dirs.Count = 0 then Exit;

    if UninstallSilent then
    begin
      for I := 0 to Dirs.Count - 1 do
        LogLine('silent uninstall: keeping ' + Dirs[I]);
      Exit;
    end;

    Msg := '是否同时删除用户数据目录？' + #13#10 + #13#10;
    for I := 0 to Dirs.Count - 1 do
      Msg := Msg + Dirs[I] + #13#10;
    Msg := Msg + #13#10 +
           '这些目录里存放着「模型接入」页配置的大模型 API Key 等信息，' + #13#10 +
           '属于你个人的配置。如果以后还要装回来，建议选「否」保留它。';

    if MsgBox(Msg, mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
    begin
      for I := 0 to Dirs.Count - 1 do
      begin
        DelTree(Dirs[I], True, True, True);
        LogLine('user chose to delete ' + Dirs[I]);
      end;
    end
    else
    begin
      for I := 0 to Dirs.Count - 1 do
        LogLine('user chose to keep ' + Dirs[I]);
    end;
  finally
    Dirs.Free;
  end;
end;
