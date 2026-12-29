import AppKit
import WebKit
let app=NSApplication.shared
app.setActivationPolicy(.prohibited)
let cfg=WKWebViewConfiguration()
cfg.websiteDataStore = .nonPersistent()
let url=URL(fileURLWithPath:FileManager.default.currentDirectoryPath).appendingPathComponent("Front-Office-Demo.html")
let page=WKWebView(frame:NSRect(x:0,y:0,width:1200,height:850),configuration:cfg)
class Test:NSObject,WKNavigationDelegate{
 func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
  webView.evaluateJavaScript("""
  (()=>{
   const $=s=>document.querySelector(s);
   const fire=(key,id)=>$('#desk [data-do="'+key+'"]'+(id===undefined?'':'[data-id="'+id+'"]')).click();
   const test=(cond,t)=>{if(!cond)throw Error(t)};
   test(document.querySelectorAll('.shirts button').length===5,'shirt count');
   const name=$('.identity').textContent;
   fire('trade');
   test($('.bio').textContent.includes('Harbor Lights')&&$('.identity').textContent===name,'trade identity');
   fire('step',1);fire('check',0);fire('check',1);
   test($('.verdict.ok'),'checks');
   test(document.querySelectorAll('.duo').length===2 && $('.duo').textContent.includes('#24 Cedar'),'after-trade labels');
   $('[data-do=preview]').click();test($('.duo').textContent.includes('At bat'),'next batter');
   fire('stale');test($('.verdict.warn'),'drift');
   fire('step',2);fire('star');test($('.guard').textContent.includes('Export blocked'),'Star');
   fire('reset');test($('.bio').textContent.includes('Summit Pines'),'reset');
   return 'WebKit local file passed';
  })()
  """){value,error in
   if let error=error {print(error as NSError);exit(1)}
   print(value ?? "empty");exit(0)
  }
 }
}
let test=Test()
page.navigationDelegate=test
page.loadFileURL(url,allowingReadAccessTo:url)
DispatchQueue.main.asyncAfter(deadline:.now()+12){print("WebKit timeout");exit(2)}
app.run()
