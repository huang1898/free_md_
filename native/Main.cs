using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Inkstone
{
    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new EditorWindow(args));
        }
    }

    sealed class EditorWindow : Form
    {
        // Keep the existing WebView origin and profile so preferences and drafts survive the rename.
        const string Origin = "https://inkstone.invalid/";
        const string Media = "https://images.inkstone.invalid/";
        const string Documents = "Markdown 文件|*.md;*.markdown;*.mdown;*.mkd;*.mkdn;*.qmd;*.rmd;*.mdwn;*.mdtxt;*.mdtext|文本文件|*.txt;*.text|所有文件|*.*";
        const string Pictures = "图片|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.bmp;*.svg;*.ico;*.avif;*.jfif";
        readonly WebView2 view = new WebView2();
        readonly JavaScriptSerializer json = new JavaScriptSerializer {MaxJsonLength = int.MaxValue};
        readonly string userDir, startPath, testLog;
        readonly string appDir = AppDomain.CurrentDomain.BaseDirectory;
        Document doc, candidate;
        string mediaKey;
        bool loaded, closing, full;
        Rectangle normalBounds;
        FormWindowState prior;
        CoreWebView2 Core {get { return view.CoreWebView2; }}
        public EditorWindow(string[] args)
        {
            bool testing = args.Length >= 2 && args[0] == "--self-test";
            if (testing) testLog = Path.Combine(Path.GetFullPath(args[1]), "result.json");
            userDir = testing ? Path.Combine(Path.GetDirectoryName(testLog), "profile") :
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Inkstone");
            startPath = testing ? Path.Combine(Path.GetDirectoryName(testLog), "fixture.md") :
                args.Length > 0 ? Path.GetFullPath(args[0]) : "";
            Directory.CreateDirectory(userDir);
            Text = "未命名 - freemd";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            float scale;
            using(var g = Graphics.FromHwnd(IntPtr.Zero)) scale = g.DpiX/96f;
            MinimumSize = new Size((int)(440*scale), (int)(305*scale));
            StartPosition = FormStartPosition.CenterScreen;
            var area = Screen.FromPoint(Cursor.Position).WorkingArea;
            Size = new Size(Math.Min((int)(1286*scale), area.Width), Math.Min((int)(1136*scale), area.Height));
            BackColor = Color.White;
            view.Dock = DockStyle.Fill;
            view.CreationProperties = new CoreWebView2CreationProperties {
                UserDataFolder = Path.Combine(userDir, "WebView2"),
                AdditionalBrowserArguments = "--disable-gpu"
            };
            Controls.Add(view);
            Shown += Start;
            FormClosing += delegate(object sender, FormClosingEventArgs e) {
                if (loaded && !closing) { e.Cancel = true; Emit(new { action = "close" }); }
            };
        }
        void Fail(string message)
        {
            if (testLog != null) File.WriteAllText(testLog, json.Serialize(new {error=message}));
            else MessageBox.Show(this, message, "freemd", MessageBoxButtons.OK, MessageBoxIcon.Error);
            closing = true;
            Close();
        }
        async void Start(object sender, EventArgs args)
        {
            try
            {
                await view.EnsureCoreWebView2Async(null);
                Core.Settings.AreDefaultContextMenusEnabled = false;
                Core.Settings.AreDevToolsEnabled = false;
                Core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                Core.Settings.IsStatusBarEnabled = false;
                Core.Settings.IsZoomControlEnabled = false;
                Core.Settings.AreHostObjectsAllowed = false;
                Core.Settings.IsPinchZoomEnabled = false;
                Core.SetVirtualHostNameToFolderMapping("inkstone.invalid", Path.Combine(appDir,"web"), CoreWebView2HostResourceAccessKind.Deny);
                Core.AddWebResourceRequestedFilter(Media + "*", CoreWebView2WebResourceContext.Image);
                Core.WebResourceRequested += ImageRequest;
                Core.NavigationStarting += (s,e) => { if (e.Uri != Origin + "index.html" || loaded) e.Cancel = true; };
                Core.NewWindowRequested += (s,e) => { e.Handled = true; };
                Core.DownloadStarting += (s,e) => { e.Cancel = true; };
                Core.PermissionRequested += (s,e) => { e.State = CoreWebView2PermissionState.Deny; };
                Core.WebMessageReceived += Receive;
                Core.ProcessFailed += (s,e) => {
                    if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                        e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
                        Fail("编辑器进程意外退出。请重新打开 freemd 并检查恢复的草稿。");
                };
                Core.Navigate(Origin + "index.html");
                view.Focus();
            }
            catch(Exception ex) { Fail("无法启动 WebView2 编辑器。\n" + ex); }
        }
        string ImagePath(string url) { return Disk.ResolveImage(doc == null ? "" : doc.path, url); }
        static string Mime(string path)
        {
            string ext = Path.GetExtension(path).ToLowerInvariant().TrimStart('.');
            if (ext == "jpg" || ext == "jfif") ext = "jpeg";
            if (ext == "svg") ext = "svg+xml";
            if (ext == "ico") ext = "x-icon";
            return "image/" + ext;
        }
        void ImageRequest(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            string root = Media + mediaKey + "/";
            try
            {
                if (e.Request.Uri.StartsWith(root, StringComparison.Ordinal))
                {
                    string path = ImagePath(Uri.UnescapeDataString(e.Request.Uri.Substring(root.Length)));
                    if (path != null && new FileInfo(path).Length < 64L * 1024 * 1024)
                    {
                        var data = new MemoryStream(File.ReadAllBytes(path), false);
                        e.Response = Core.Environment.CreateWebResourceResponse(data, 200, "OK",
                            "Content-Type: " + Mime(path) + "\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'");
                        return;
                    }
                }
            }
            catch (Exception) { }
            e.Response = Core.Environment.CreateWebResourceResponse(null, 404, "Not Found", "");
        }
        void Emit(object data) { if (!IsDisposed && !closing) Core.PostWebMessageAsJson(json.Serialize(data)); }
        async void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            if (args.Source != Origin + "index.html") return;
            int id = 0;
            try
            {
                var req = json.Deserialize<Dictionary<string,object>>(args.WebMessageAsJson);
                id = Convert.ToInt32(req["id"]);
                if ((string)req["op"]=="dropPath" && args.AdditionalObjects.Count==1)
                {
                    var file = args.AdditionalObjects[0] as CoreWebView2File;
                    if (file != null) req["path"] = file.Path;
                }
                // Dialogs must run outside the WebView2 callback to avoid nested message loops.
                await Task.Yield();
                var result = await Dispatch((string)req["op"], req);
                Emit(new { id, result });
            }
            catch (Exception ex) { Emit(new { id, error=ex.Message }); }
        }
        object Adopt(Document next)
        {
            // Existing image elements keep their original URL across Ctrl+S.
            if (doc == null || doc.path != next.path)
                mediaKey = Guid.NewGuid().ToString("N");
            doc = next;
            return new { doc, media = Media + mediaKey + "/" };
        }
        string PickFile(string filter)
        {
            using (var d = new OpenFileDialog {Filter = filter, RestoreDirectory = true})
            {
                if (doc != null && doc.path != "") d.InitialDirectory = Path.GetDirectoryName(doc.path);
                return d.ShowDialog(this) == DialogResult.OK ? d.FileName : null;
            }
        }
        string PickSave(string ext)
        {
            string name = doc == null || doc.path == "" ? "未命名" : Path.GetFileNameWithoutExtension(doc.path);
            using (var d = new SaveFileDialog { FileName = name + "." + ext, DefaultExt = ext,
                Filter = ext=="md" ? Documents : ext.ToUpperInvariant() + " 文件|*." + ext,
                RestoreDirectory=true, OverwritePrompt=true })
            {
                if (doc != null && doc.path != "") d.InitialDirectory = Path.GetDirectoryName(doc.path);
                return d.ShowDialog(this)==DialogResult.OK ? d.FileName : null;
            }
        }
        object Save(string text, bool copy)
        {
            bool pick = copy || doc == null || doc.path == "";
            string path = pick ? PickSave("md") : doc.path;
            if (path == null) return null;
            try { return Adopt(Disk.Save(path,text,pick ? null : doc.stamp,pick)); }
            catch(ConflictException ex)
            {
                var choice = MessageBox.Show(this, ex.Message + "\n\n是：另存为\n否：覆盖磁盘文件\n取消：继续编辑",
                    "文件已更改",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button3);
                if (choice == DialogResult.Yes) return Save(text, true);
                if (choice == DialogResult.No) return Adopt(Disk.Save(path,text,null,true));
                return null;
            }
        }
        void Fullscreen()
        {
            if (!full)
            {
                prior = WindowState;
                WindowState = FormWindowState.Normal;
                normalBounds = Bounds;
                var screen = Screen.FromControl(this);
                FormBorderStyle = FormBorderStyle.None;
                Bounds = screen.Bounds;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                Bounds = normalBounds;
                WindowState = prior;
            }
            full = !full;
        }
        async Task<object> Export(string kind, string data, int width, int height)
        {
            string ext = kind == "plainHtml" ? "html" : kind;
            bool exchange = ext=="docx" || ext=="epub" || ext=="rtf";
            if (!exchange && ext != "pdf" && ext != "html" && ext != "txt" && ext != "png") throw new ArgumentException();
            string path = testLog == null ? PickSave(ext) : Path.Combine(Path.GetDirectoryName(testLog), (kind=="plainHtml"?"plain.":"output.") + ext);
            if (path == null) return null;
            if (doc != null && string.Equals(path,doc.path,StringComparison.OrdinalIgnoreCase)) throw new IOException("请不要覆盖当前文档。");
            string temp = Path.Combine(Path.GetDirectoryName(path), "." + Guid.NewGuid().ToString("N") + "." + ext);
            try
            {
                if (exchange)
                {
                    string source = doc.path;
                    await Task.Run(() => Exchange.Export(kind,temp,data,source,Path.GetFileNameWithoutExtension(path)));
                }
                else if (kind == "pdf")
                {
                    var settings = Core.Environment.CreatePrintSettings();
                    settings.ShouldPrintBackgrounds = true;
                    settings.ShouldPrintHeaderAndFooter = false;
                    settings.PageWidth = 8.2677; settings.PageHeight = 11.6929;
                    if (!await Core.PrintToPdfAsync(temp,settings)) throw new IOException("PDF 导出失败。");
                }
                else if (kind == "png")
                {
                    if (width < 1 || height < 1 || (long)width * height > 60000000 || height > 32000)
                        throw new IOException("文档过长，建议导出为 PDF。");
                    string result = await Core.CallDevToolsProtocolMethodAsync("Page.captureScreenshot",
                        json.Serialize(new {format="png", captureBeyondViewport=true,clip=new {x=0,y=0,width,height,scale=1}}));
                    File.WriteAllBytes(temp, Convert.FromBase64String((string)json.Deserialize<Dictionary<string,object>>(result)["data"]));
                }
                else File.WriteAllText(temp, data, new UTF8Encoding(false));
                if (File.Exists(path)) File.Replace(temp,path,null); else File.Move(temp,path);
                return path;
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }
        async Task<object> Dispatch(string op, Dictionary<string,object> req)
        {
            Func<string,string> str = key => req.ContainsKey(key) ? Convert.ToString(req[key]) : "";
            string path=str("path");
            switch(op)
            {
                case "init":
                    loaded=true;
                    return new { startPath=Directory.Exists(startPath) ? "" : startPath,
                        folder=Directory.Exists(startPath) ? startPath : "", test=testLog!=null,
                        guide=Path.Combine(appDir, "使用指南.md") };
                case "title": Text = str("name") + " - freemd"; return null;
                case "new": candidate = new Document { path="",text="",stamp="",encoding="UTF-8",eol="CRLF" }; return candidate;
                case "newWindow": Process.Start(Application.ExecutablePath); return null;
                case "pickOpen": return PickFile(Documents);
                case "dropPath": return path;
                case "changed":
                    var previous = doc;
                    if (previous == null || previous.path=="" || !File.Exists(previous.path)) return false;
                    return (await Task.Run(() => Disk.Read(previous.path))).stamp != previous.stamp;
                case "importDocx":
                    string word = PickFile("Word 文档|*.docx");
                    if (word == null) return null;
                    return await Task.Run(() => Exchange.Import(word));
                case "read":
                    candidate = await Task.Run(() => Disk.Read(path));
                    return candidate;
                case "accept":
                    if (candidate == null || path != candidate.path || str("stamp") != candidate.stamp)
                        throw new IOException("待打开的文档已更改，请重试。");
                    Adopt(candidate);
                    candidate = null;
                    return Media + mediaKey + "/";
                case "save":
                    if (doc == null || path != doc.path || str("stamp") != doc.stamp)
                        throw new IOException("文档已切换，已取消保存。");
                    return Save(str("text"),str("copy")=="yes");
                case "ask":
                    return MessageBox.Show(this,"是否保存对“"+str("name")+"”的更改？","freemd",
                        MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question).ToString();
                case "pickFolder":
                    using(var dialog = new FolderBrowserDialog { Description="选择要打开的文件夹",SelectedPath=path})
                        return dialog.ShowDialog(this)==DialogResult.OK ? dialog.SelectedPath : null;
                case "tree": return await Task.Run(() => Disk.Tree(path));
                case "search": return await Task.Run(() => Disk.Search(path,str("query")));
                case "pickImage": return PickFile(Pictures);
                case "image":
                    string img=ImagePath(str("url"));
                    if (img == null || new FileInfo(img).Length > 32*1024*1024) return null;
                    return "data:"+Mime(img)+";base64,"+Convert.ToBase64String(File.ReadAllBytes(img));
                case "putImage":
                    if (doc == null || doc.path=="") throw new IOException("请先保存文档。");
                    if (doc.path != path) throw new IOException("文档已切换，已取消粘贴。");
                    return Disk.SaveImage(doc.path,Convert.FromBase64String(str("data")));
                case "clipRead": return Clipboard.GetText();
                case "clipHtml": return Clipboard.GetText(TextDataFormat.Html);
                case "clipImage":
                    if (!Clipboard.ContainsImage()) return null;
                    using(var image=Clipboard.GetImage())
                    using(var stream=new MemoryStream()) { image.Save(stream,ImageFormat.Png); return Convert.ToBase64String(stream.ToArray()); }
                case "clipWrite": if (str("text")!="") Clipboard.SetText(str("text")); return null;
                case "reveal":
                    if (doc!=null && File.Exists(doc.path)) Process.Start(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe"),"/select,\""+doc.path+"\"");
                    return null;
                case "link":
                    Uri u;
                    if (Uri.TryCreate(str("url"),UriKind.Absolute,out u) && (u.Scheme=="https" || u.Scheme=="http" || u.Scheme=="mailto"))
                        Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute=true });
                    else throw new IOException("仅支持网页、电子邮件及 Markdown 文档链接。");
                    return null;
                case "print": Core.ShowPrintUI(); return null;
                case "export": return await Export(str("kind"),str("data"),Convert.ToInt32(req["width"]),Convert.ToInt32(req["height"]));
                case "fullscreen": Fullscreen(); return full;
                case "top": TopMost=!TopMost; return TopMost;
                case "close": closing=true; Close(); return null;
                case "snapshot":
                    if(testLog!=null)
                    {
                        string imageName = str("name");
                        if (imageName!="guide" && imageName!="source" && imageName!="menu" && imageName!="table") imageName="window";
                        using(var stream=File.Create(Path.Combine(Path.GetDirectoryName(testLog), imageName + ".png")))
                            await Core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,stream);
                    }
                    return null;
                case "report":
                    if (testLog!=null) { File.WriteAllText(testLog,str("data")); closing=true; Close(); }
                    return null;
                default: throw new InvalidOperationException("未识别的操作：" + op);
            }
        }
    }
}

