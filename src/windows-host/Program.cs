
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Host
{
    const string InternalOrigin = "https://tiku-v1-internal.invalid";
    const string KeyPrefix = "Tiku-V1-Internal-";
    static readonly HashSet<string> InternalRuntimes = new(StringComparer.Ordinal)
    {
        "157.0.4341.60", "158.0.4370.45", "158.0.4370.61"
    };
    static readonly CngProvider Provider = CngProvider.MicrosoftSoftwareKeyStorageProvider;
    static readonly Encoding Utf8 = new UTF8Encoding(false, true);
    static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    static byte[] Bytes(string resource)
    {
        using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource)!;
        using var mem = new MemoryStream();
        stream.CopyTo(mem);
        return mem.ToArray();
    }
    static string Hash(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
    static byte[] RandomBytes(int n) => RandomNumberGenerator.GetBytes(n);

    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        var workspace = args.Length switch
        {
            0 => "main",
            2 when args[0] == "--workspace" &&
                System.Text.RegularExpressions.Regex.IsMatch(args[1], @"\A[a-z][a-z0-9-]{0,31}\z") => args[1],
            _ => null
        };
        if (workspace is null)
        {
            MessageBox.Show("无法识别工作区参数。请直接打开程序。", "题库 · Windows 内部版");
            return;
        }
        var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "TikuCommercialPrivate", "v1-internal", "windows-step1", "profiles", workspace);
        using var activeWorkspace = new Mutex(false, "Local\\TikuV1Internal-" + Hash(Utf8.GetBytes(root.ToUpperInvariant())));
        try
        {
            if (!activeWorkspace.WaitOne(0))
            {
                MessageBox.Show("这个工作区已经打开。", "题库 · Windows 内部版");
                return;
            }
        }
        catch (AbandonedMutexException)
        {
            // Windows transfers ownership to this process after an interrupted launch.
        }

        try
        {
            Directory.CreateDirectory(root);
            OpenWorkspaceWindow(workspace, root);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            MessageBox.Show($"无法打开测试资料目录。\n{error.Message}", "题库 · Windows 内部版");
        }
        finally
        {
            activeWorkspace.ReleaseMutex();
        }
    }

    static void OpenWorkspaceWindow(string workspace, string root)
    {
        var profile = Path.Combine(root, "webview");
        var identity = Path.Combine(root, "identity.json");
        var exports = Path.Combine(root, "exports");
        Directory.CreateDirectory(exports);
        var documentUri = InternalOrigin + "/core.html";
        using var view = new WebView2 { Dock = DockStyle.Fill };
        using var form = new Form
        {
            Width = 940, Height = 810, MinimumSize = new Size(560, 500),
            StartPosition = FormStartPosition.CenterScreen,
            Text = "题库 · Windows 内部版 · " + (workspace == "recovery" ? "恢复工作区" : workspace == "main" ? "主工作区" : workspace)
        };
        using var menu = new MenuStrip();
        var workspaceMenu = new ToolStripMenuItem("工作区");
        var openRecovery = new ToolStripMenuItem("打开恢复工作区") { Enabled = workspace != "recovery" };
        var showExports = new ToolStripMenuItem("打开导出目录");
        openRecovery.Click += (_, _) => StartWorkspaceAction(new System.Diagnostics.ProcessStartInfo(Environment.ProcessPath!, "--workspace recovery"));
        showExports.Click += (_, _) => StartWorkspaceAction(new System.Diagnostics.ProcessStartInfo(exports) { UseShellExecute = true });
        workspaceMenu.DropDownItems.AddRange([openRecovery, showExports]);
        menu.Items.Add(workspaceMenu);
        form.MainMenuStrip = menu;
        form.Controls.Add(view);
        form.Controls.Add(menu);

        void StartWorkspaceAction(System.Diagnostics.ProcessStartInfo launch)
        {
            try { System.Diagnostics.Process.Start(launch)?.Dispose(); }
            catch (System.ComponentModel.Win32Exception error)
            {
                MessageBox.Show(form, error.Message, "无法打开");
            }
        }

        void Log(string kind, object details) => File.AppendAllText(Path.Combine(root,"host.jsonl"),
            JsonSerializer.Serialize(new {kind,details},Json)+Environment.NewLine,Utf8);
        var phase="starting";
        var session="";
        var ids=new HashSet<string>(StringComparer.Ordinal);
        
        bool acceptedNavigation=false;
        bool originReady=false;
        bool delivered=false;


        CngKey EnvironmentKey(bool create)
        {
            if(File.Exists(identity)) {
                var name=File.ReadAllText(identity,Utf8);
                if(!name.StartsWith(KeyPrefix,StringComparison.Ordinal) ||
                    !Guid.TryParseExact(name[KeyPrefix.Length..],"N",out _))
                    throw new InvalidDataException();
                return CngKey.Open(name,Provider,CngKeyOpenOptions.UserKey);
            }
            if(!create)throw new FileNotFoundException();
            var keyName=KeyPrefix+Guid.NewGuid().ToString("N");
            var key=CngKey.Create(CngAlgorithm.ECDsaP256,keyName,new CngKeyCreationParameters {
                Provider=Provider, ExportPolicy=CngExportPolicies.None, KeyUsage=CngKeyUsages.Signing
            });
            try {
                using var file=new FileStream(identity,FileMode.CreateNew,FileAccess.Write,FileShare.None);
                file.Write(Utf8.GetBytes(keyName));file.Flush(true);
                return key;
            } catch {key.Delete();key.Dispose();throw;}
        }
        static byte[] Public(CngKey key)
        {
            var blob=key.Export(CngKeyBlobFormat.EccPublicBlob);
            if(blob.Length!=72 || BitConverter.ToUInt32(blob,4)!=32)throw new CryptographicException();
            return [4,..blob.AsSpan(8).ToArray()];
        }
        object Info(bool create)
        {
            using var key=EnvironmentKey(create);
            var pub=Public(key);
            bool exportable;
            try {key.Export(CngKeyBlobFormat.Pkcs8PrivateBlob);exportable=true;}
            catch(CryptographicException){exportable=false;}
            return new {raw=Convert.ToBase64String(pub),sha256=Hash(pub),
                provider=key.Provider!.Provider, scope=key.IsMachineKey?"machine":"user",exportable};
        }
        object SaveLocalJson(JsonElement parameters)
        {
            if (!parameters.EnumerateObject().Select(item => item.Name).Order().SequenceEqual(new[] { "content", "name" }))
                throw new InvalidDataException();
            var name = parameters.GetProperty("name").GetString();
            var content = parameters.GetProperty("content").GetString();
            if (name is null || content is null ||
                !System.Text.RegularExpressions.Regex.IsMatch(name,
                    @"\A(activation-request|learning-backup)-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.json\z"))
                throw new InvalidDataException();
            var bytes = Convert.FromBase64String(content);
            if (bytes.Length == 0 || bytes.Length > 512 * 1024) throw new InvalidDataException();
            using var data = JsonDocument.Parse(bytes);
            if (data.RootElement.ValueKind != JsonValueKind.Object) throw new InvalidDataException();

            var target = Path.Combine(exports, name);
            var temporary = target + "." + Guid.NewGuid().ToString("N") + ".tmp";
            using (var file = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                file.Write(bytes);
                file.Flush(flushToDisk: true);
            }
            File.Move(temporary, target);
            Log("exported", new { name, bytes = bytes.Length });
            return new { name };
        }

        object Sign(JsonElement a, string expectedArtifact)
        {
            var keys=a.EnumerateObject().Select(p=>p.Name).Order().ToArray();
            if(!keys.SequenceEqual(new[]{"artifact","binding","challenge","purpose"})) throw new InvalidDataException();
            var challenge=Convert.FromBase64String(a.GetProperty("challenge").GetString()!);
            var purpose=a.GetProperty("purpose").GetString();
            var binding=a.GetProperty("binding").GetString()!;
            var artifact=a.GetProperty("artifact").GetString()!;
            if(artifact!=expectedArtifact || challenge.Length!=32 || purpose is not ("REQUEST" or "ACTIVATE") ||
                !System.Text.RegularExpressions.Regex.IsMatch(binding,@"\A[a-zA-Z0-9_-]{1,70}\z") ||
                !System.Text.RegularExpressions.Regex.IsMatch(artifact,@"\A[a-f0-9]{64}\z"))
                throw new InvalidDataException();
            using var key=EnvironmentKey(false);
            using var ec=new ECDsaCng(key);
            byte[] message=[..Utf8.GetBytes($"TIKU-WINDOWS-V1-INTERNAL-{purpose}\n1\n{binding}\n{artifact}\n"),..challenge];
            var sig=ec.SignData(message,HashAlgorithmName.SHA256,DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
            return new {sig=Convert.ToBase64String(sig)};
        }

        form.Shown += async (_,_) => {
            try {
                byte[] html=Bytes("Core.TEST-ONLY.html");
                var digest=Hash(html);
                if(digest!=Utf8.GetString(Bytes("core.sha256")).Trim())throw new InvalidDataException("ARTIFACT_HASH");
                var env=(await CoreWebView2Environment.CreateAsync(null,profile,new CoreWebView2EnvironmentOptions(
                    "--disable-background-networking --disable-component-update --proxy-server=http://127.0.0.1:1 --proxy-bypass-list=<-loopback> --host-resolver-rules=\"MAP * ~NOTFOUND\"")))!;
                if (!InternalRuntimes.Contains(env.BrowserVersionString))
                    throw new InvalidDataException($"当前 WebView2 {env.BrowserVersionString} 尚未纳入这个内部版本。");
                await view.EnsureCoreWebView2Async(env);
                var web=view.CoreWebView2!;
                web.Settings.AreHostObjectsAllowed=false;
                web.Settings.AreDevToolsEnabled=false;
                web.Settings.AreDefaultContextMenusEnabled=false;
                web.Settings.AreBrowserAcceleratorKeysEnabled=false;
                web.Settings.IsWebMessageEnabled = true;
                web.NavigationStarting+=(_,e)=>{
                    if(e.Uri!=documentUri || acceptedNavigation){e.Cancel=true;Log("navigation-denied",new {top=true});return;}
                    acceptedNavigation=true;
                };
                web.FrameNavigationStarting+=(_,e)=>{e.Cancel=true;Log("frame-denied",new {top=false});};
                web.NewWindowRequested+=(_,e)=>{e.Handled=true;Log("window-denied",new {denied=true});};
                web.PermissionRequested+=(_,e)=>{e.State=CoreWebView2PermissionState.Deny;};
                web.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
                web.WebResourceRequested+=(_,e)=>{
                    if(e.Request.Uri==documentUri && e.Request.Method=="GET" && !delivered) {
                        delivered=true;
                        e.Response=env.CreateWebResourceResponse(new MemoryStream(html,false),200,"OK",
                            "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n");
                        Log("html",new {uri=documentUri,sha256=digest,bytes=html.Length});
                    } else {
                        e.Response=env.CreateWebResourceResponse(new MemoryStream(),403,"Forbidden","Cache-Control: no-store\r\n");
                        Log("resource-denied",new {denied=true});
                    }
                };
                void Disconnect()
                {
                    session="";
                    ids.Clear();
                    if(originReady && web.Settings.IsWebMessageEnabled)web.PostWebMessageAsJson("{\"disconnect\":true}");
                    Log("disconnect",new {phase});
                }
                form.FormClosing += (_, _) =>
                {
                    try { Disconnect(); }
                    catch (InvalidOperationException) { }
                };
                web.ProcessFailed+=(_,_)=>{Disconnect();form.Close();};
                web.NavigationCompleted+=(_,e)=>{
                    if(originReady)return;
                    if(!e.IsSuccess || !delivered || web.Source!=documentUri){Log("navigation-failed",new {e.IsSuccess});form.Close();return;}
                    originReady=true;
                    session=Convert.ToHexString(RandomBytes(24)).ToLowerInvariant();
                    if(web.Settings.IsWebMessageEnabled)web.PostWebMessageAsJson(JsonSerializer.Serialize(new {
                        hello=true,v=1,session,artifact=digest,origin=InternalOrigin
                    },Json));
                    Log("ready",new {runtime=env.BrowserVersionString,pid=web.BrowserProcessId,source=web.Source});
                    phase="ready";
                };
                web.WebMessageReceived+=(sender,e)=>{
                    if(!originReady || e.Source!=documentUri || web.Source!=documentUri || session.Length==0){
                        Log("bridge-denied",new {code="SOURCE_OR_SESSION"});return;
                    }
                    string rid="";
                    try {
                        var input=e.WebMessageAsJson;
                        var inputLength = Utf8.GetByteCount(input);
                        if(inputLength > 710*1024) throw new InvalidDataException();
                        using var message=JsonDocument.Parse(input);
                        var m=message.RootElement;
                        if(!m.EnumerateObject().Select(p=>p.Name).Order().SequenceEqual(
                            new[]{"length","method","params","requestId","session","v"})) throw new InvalidDataException();
                        rid=m.GetProperty("requestId").GetString()!;
                        var method=m.GetProperty("method").GetString();
                        if(method != "save-local-json" && inputLength > 300*1024) throw new InvalidDataException();
                        var parameters=m.GetProperty("params");
                        if(m.GetProperty("v").GetInt32()!=1)throw new ArgumentException("BRIDGE_VERSION");
                        if(m.GetProperty("session").GetString()!=session)throw new ArgumentException("STALE_SESSION");
                        if(!Guid.TryParseExact(rid,"D",out _) ||
                            parameters.ValueKind!=JsonValueKind.Object ||
                            Utf8.GetByteCount(parameters.GetRawText())!=m.GetProperty("length").GetInt32())throw new InvalidDataException();
                        if(method != "alive" && (ids.Count >= 4096 || !ids.Add(rid))) throw new ArgumentException("REQUEST_REPLAY");
                        object result=method switch {
                            "alive" when parameters.GetRawText()=="{}"=>new {alive=true},
                            "identity" when parameters.GetRawText()=="{}"=>Info(false),
                            "initialize-identity" when parameters.GetRawText()=="{}"=>Info(true),
                            "sign"=>Sign(parameters,digest),
                            "save-local-json" => SaveLocalJson(parameters),
                            _=>throw new NotSupportedException()
                        };
                        web.PostWebMessageAsJson(JsonSerializer.Serialize(new {requestId=rid,ok=true,result},Json));
                        if (method != "alive") Log("bridge",new {method,ok=true});
                    } catch(Exception error) {
                        var code=error switch {
                            ArgumentException x when x.Message is "BRIDGE_VERSION" or "STALE_SESSION" or "REQUEST_REPLAY"=>x.Message,
                            FileNotFoundException=>"IDENTITY_MISSING", CryptographicException=>"KEY_UNAVAILABLE",
                            UnauthorizedAccessException=>"IO_DENIED", IOException when error is not InvalidDataException=>"IO_FAILED",
                            NotSupportedException=>"METHOD_DENIED", _=>"BAD_REQUEST"
                        };
                        web.PostWebMessageAsJson(JsonSerializer.Serialize(new {requestId=rid,ok=false,code},Json));
                        Log("bridge",new {ok=false,code});
                    }
                };
                web.Navigate(documentUri);
            } catch(Exception e) {
                Log("fatal",new {type=e.GetType().Name,message=e.Message});
                view.Visible = false;
                form.Controls.Add(new Label
                {
                    Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
                    Text = $"启动失败。\n{e.Message}\n\n诊断文件：{Path.Combine(root, "host.jsonl")}"
                });
                menu.BringToFront();
            }
        };
        Application.Run(form);
    }
}




