using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed class Atlas : Form {
    const string Url = "http://127.0.0.1:18746/";
    static readonly string Root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".."));
    readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(24,24,24) };
    readonly Timer timer = new Timer { Interval = 32 };
    Process server;
    IntPtr host;
    Rectangle original, adjusted;
    bool restoreMax;
    int ticks;

    [StructLayout(LayoutKind.Sequential)]
    struct Rect {
        public int L,T,R,B;
        public Rectangle Value { get { return Rectangle.FromLTRB(L,T,R,B); } }
    }
    [DllImport("user32.dll")] internal static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect r);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int mode);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,int cmd);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,int flags);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h,int attr,out Rect r,int size);

    static IntPtr FindHost() {
        foreach (string name in new[]{"Codex","ChatGPT"}) {
            IntPtr best=IntPtr.Zero;
            long area=0;
            foreach(var p in Process.GetProcessesByName(name)) using(p) {
                try {
                    IntPtr h=p.MainWindowHandle;
                    Rect r;
                    if(h==IntPtr.Zero || !GetWindowRect(h,out r)) continue;
                    long a=(long)r.Value.Width*r.Value.Height;
                    if(a>area) { best=h; area=a; }
                } catch(InvalidOperationException) {}
            }
            if(best!=IntPtr.Zero) return best;
        }
        return IntPtr.Zero;
    }
    internal static Rectangle Frame(IntPtr h) {
        Rect r;
        if(DwmGetWindowAttribute(h,9,out r,16)!=0) GetWindowRect(h,out r);
        return r.Value;
    }
    void Follow() {
        if(!IsWindow(host)) {
            if(host!=IntPtr.Zero) { Close(); return; }
            if(ticks++%30!=0) return;
            host=FindHost();
            if(host==IntPtr.Zero) return;
        }
        if(IsIconic(host)||!IsWindowVisible(host)) {
            if(Visible) Hide();
            return;
        }
        Rectangle work=Screen.FromHandle(host).WorkingArea;
        double scale=GetDpiForWindow(host)/96.0;
        int min=Math.Min((int)(330*scale),work.Width/3);
        int max=(int)(610*scale);
        bool dragging=GetAsyncKeyState(1)<0;
        bool zoomed=IsZoomed(host);
        if(zoomed && !dragging) {
            ShowWindow(host,9);
            if(IsZoomed(host)) return;
            restoreMax=true;
        }
        Rectangle r=Frame(host);
        if(r.Width<=0 || r.Height<=0) return;
        // Reserve space only after the user releases the window.
        if(!dragging && (zoomed || (work.Right-r.Right<min && r!=adjusted))) {
            Rect raw;
            GetWindowRect(host,out raw);
            original=raw.Value;
            int width=zoomed ? work.Width-Math.Min(max,work.Width/3) : Math.Min(r.Width,work.Width-min);
            int x=zoomed ? work.Left : work.Right-min-width;
            int y=zoomed ? work.Top : r.Top;
            int height=zoomed ? work.Height : r.Height;
            SetWindowPos(host,IntPtr.Zero,x+raw.L-r.X,y+raw.T-r.Y,
                width+original.Width-r.Width,height+original.Height-r.Height,0x14);
            r=adjusted=Frame(host);
        } else if(!dragging && r!=adjusted) {
            restoreMax=false;
            adjusted=Rectangle.Empty;
        }
        int w=Math.Min(Math.Max(min,Math.Min(max,r.Width/2)),Math.Max(min,work.Right-r.Right));
        Rectangle next=new Rectangle(Math.Min(r.Right,work.Right-w),r.Y,w,r.Height);
        if(Bounds!=next) Bounds=next;
        if(!Visible) Show();
        if(GetForegroundWindow()==host && GetWindow(host,3)!=Handle)
            SetWindowPos(Handle,IntPtr.Zero,0,0,0,0,0x13);
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override void OnFormClosing(FormClosingEventArgs e) {
        timer.Stop();
        if(IsWindow(host) && !IsIconic(host) && Frame(host)==adjusted) {
            SetWindowPos(host,IntPtr.Zero,original.X,original.Y,original.Width,original.Height,0x14);
            if(restoreMax) ShowWindow(host,3);
        }
        view.Dispose();
        if(server!=null) { server.StandardInput.Close(); server.Dispose(); }
        base.OnFormClosing(e);
    }
    static async Task<bool> Ready() {
        var req=(HttpWebRequest)WebRequest.Create(Url);
        req.Proxy=null;
        req.AllowAutoRedirect=false;
        try {
            using(var res=await req.GetResponseAsync())
            using(var reader=new StreamReader(res.GetResponseStream()))
                return (await reader.ReadToEndAsync()).Contains("id=\"closeMap\"");
        } catch(WebException) { return false; }
    }
    static void OpenLink(string url) {
        Uri u;
        if(Uri.TryCreate(url,UriKind.Absolute,out u) &&
            (u.Scheme=="https" || u.Scheme=="http" || (u.Scheme=="codex" && u.Host=="threads")))
            Process.Start(new ProcessStartInfo(u.AbsoluteUri){UseShellExecute=true});
    }
    protected override async void OnShown(EventArgs e) {
        base.OnShown(e);
        try {
            bool ready=await Ready();
            if(IsDisposed) return;
            if(!ready) {
                server=Process.Start(new ProcessStartInfo("node.exe","--no-warnings server.js --desktop"){
                    WorkingDirectory=Root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true
                });
                for(int i=0; i<60; ++i) {
                    await Task.Delay(150);
                    if(await Ready()) break;
                    if(server.HasExited || i==59) throw new Exception("地图服务启动失败，请检查 Node.js 24 和端口 18746。");
                }
            }
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Root,".atlas","desktop-profile"));
            if(IsDisposed) return;
            await view.EnsureCoreWebView2Async(env);
            var core=view.CoreWebView2;
            core.Settings.IsStatusBarEnabled=false;
            core.Settings.AreDevToolsEnabled=false;
            core.NavigationStarting+=(s,a)=>{
                if(!a.Uri.StartsWith(Url,StringComparison.Ordinal)){
                    a.Cancel=true;
                    if(a.IsUserInitiated) OpenLink(a.Uri);
                }
            };
            core.NewWindowRequested+=(s,a)=>{ a.Handled=true; if(a.IsUserInitiated) OpenLink(a.Uri); };
            core.WebMessageReceived+=(s,a)=>{
                if(a.Source.StartsWith(Url,StringComparison.Ordinal) && a.WebMessageAsJson=="\"close\"")
                    BeginInvoke(new Action(Close));
            };
            core.Navigate(Url);
            timer.Tick+=(s,a)=>Follow();
            Follow();
            timer.Start();
        } catch(Exception err) {
            if(!IsDisposed) { MessageBox.Show(err.Message,"项目地图"); Close(); }
        }
    }
    internal Atlas(IntPtr target = default(IntPtr)) {
        host=target;
        Text="Codex Atlas · 项目地图";
        FormBorderStyle=FormBorderStyle.None;
        BackColor=view.DefaultBackgroundColor;
        StartPosition=FormStartPosition.Manual;
        var area=Screen.PrimaryScreen.WorkingArea;
        int width=Math.Min(520,area.Width/2);
        Bounds=new Rectangle(area.Right-width,area.Top,width,area.Height);
        Controls.Add(view);
    }
    [STAThread] static void Main() {
        bool first;
        using(var mutex=new System.Threading.Mutex(true,@"Local\ThesisAtlas18746",out first)) {
            if(!first) return;
            SetProcessDpiAwarenessContext(new IntPtr(-4));
            Application.EnableVisualStyles();
            Application.Run(new Atlas());
        }
    }
}

