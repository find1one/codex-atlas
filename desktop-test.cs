using System;
using System.Windows.Forms;
using System.Drawing;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.WinForms;
class Smoke {
 [STAThread] static void Main(){
  Atlas.SetProcessDpiAwarenessContext(new IntPtr(-4));
  Application.EnableVisualStyles();
  var f=new Form{Text="Atlas docking test",Bounds=new Rectangle(10,30,640,600),StartPosition=FormStartPosition.Manual};
  f.Show();
  var a=new Atlas(f.Handle);
  var v=(WebView2)a.Controls[0];
  a.Shown+=async (s,e)=>{
   try{
    for(int i=0;i<100;i++){
      await Task.Delay(150);
      if(v.CoreWebView2!=null && await v.ExecuteScriptAsync("!!document.querySelector('.desktop #tree button')")=="true")break;
    }
    Console.WriteLine(await v.ExecuteScriptAsync("[document.title,document.body.className,document.querySelectorAll('#tree button').length,innerWidth,document.body.scrollWidth,document.querySelector('nav').clientHeight]"));
    if(await v.ExecuteScriptAsync("!!document.querySelector('.desktop #tree button')")!="true")throw new Exception("page");
    Check(f,a);
    await CheckColumns(v);
    f.Bounds=new Rectangle(50,85,1050,740);
    await Task.Delay(450);Check(f,a);
    await CheckColumns(v);
    await CheckMath(v);
    f.WindowState=FormWindowState.Minimized;
    await Task.Delay(400);if(a.Visible)throw new Exception("min");
    f.WindowState=FormWindowState.Normal;
    await Task.Delay(400);Check(f,a);
    f.WindowState=FormWindowState.Maximized;
    await Task.Delay(700);Check(f,a);
    await v.ExecuteScriptAsync("document.getElementById('closeMap').click()");
    await Task.Delay(500);
    if(!a.IsDisposed || f.WindowState!=FormWindowState.Maximized)throw new Exception("close/restore");
    Console.WriteLine("PASS");
   }catch(Exception ex){Console.WriteLine(ex);Environment.ExitCode=1;}
   finally{if(!a.IsDisposed)a.Close();f.Close();}
  };
  a.Show();Application.Run(f);
 }
 static async Task CheckMath(WebView2 v){
    var result=await v.ExecuteScriptAsync(@"(()=>{
      const box=document.createElement('div');
      document.querySelector('article').append(box);
      const render=markdownView();
      render(box,'\\[\nR=\\frac{|I_n-I_0|}\n{\\sum_{i=1}^{n}|I_i-I_{i-1}|+\\varepsilon}\n\\]\n\n其中 \\(R\\) 和 $x^2$。\n\n$$a+b$$\n\n\x60$x$\x60');
      const display=box.querySelector('.katex-display');
      if(!display || !display.querySelector('.mfrac') || !display.querySelector('munderover,msubsup') ||
         box.querySelectorAll('.katex').length!==4 || !box.querySelector('code'))return false;
      box.id='math-test';
      Promise.all(['Main','Math','Size1','Size2'].map(name=>document.fonts.load(
        (name==='Math'?'italic ':'')+'16px KaTeX_'+name))).then(faces=>{
          box.dataset.loaded=faces.every(list=>list.length>0);
        });
      return true;
    })()");
    if(result!="true")throw new Exception("formula rendering");
    for(int i=0;i<40;i++){
      if(await v.ExecuteScriptAsync("document.getElementById('math-test').dataset.loaded==='true'")=="true")break;
      if(i==39)throw new Exception("KaTeX fonts");
      await Task.Delay(100);
    }
    Console.WriteLine(await v.ExecuteScriptAsync(@"(()=>{
      const box=document.getElementById('math-test'),d=box.querySelector('.katex-display');
      const info=[d.clientWidth,d.scrollWidth,document.fonts.check('16px KaTeX_Main'),document.fonts.check('16px KaTeX_Size2')];
      box.remove();return info;
    })()"));
 }
 static async Task CheckColumns(WebView2 v){
    var result=await v.ExecuteScriptAsync(@"(()=>{
      const left=document.querySelector('aside'),right=document.querySelector('article');
      const toggle=document.querySelector('#toggleTree');
      const aligned=()=>left.offsetWidth>0 && Math.abs(right.offsetLeft-left.offsetWidth-1)<=1 &&
        left.offsetTop===right.offsetTop && Math.abs(right.getBoundingClientRect().right-innerWidth)<=1;
      const before=aligned();
      toggle.click();
      const hidden=Math.abs(right.offsetWidth-innerWidth)<=1 && left.offsetWidth===0;
      toggle.click();
      return before && hidden && aligned() || [before,hidden,left.offsetWidth,right.offsetLeft,right.offsetWidth,innerWidth];
    })()");
    if(result!="true")throw new Exception("desktop columns "+result);
    Console.WriteLine(await v.ExecuteScriptAsync("[innerWidth,...['aside','article','nav'].map(s=>{const el=document.querySelector(s);return [el.clientWidth,el.scrollWidth]})]"));
 }
 static void Check(Form f,Form a){
   var frame=Atlas.Frame(f.Handle);
   Console.WriteLine(frame+" "+a.Bounds);
   if(!a.Visible || frame.Right!=a.Left || frame.Top!=a.Top || frame.Height!=a.Height)throw new Exception("alignment");
 }
}
