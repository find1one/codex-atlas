import AppKit
import WebKit

@main
@MainActor
final class Atlas: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    static func main() {
        #if SMOKE
        // A double-click on the test bundle must never edit a real project.
        guard CommandLine.arguments.dropFirst().first == "--fixture" else { return }
        #endif
        let app = NSApplication.shared
        let delegate = Atlas()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }

    private let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 520, height: 720),
                                  styleMask: [.titled, .closable, .miniaturizable, .resizable],
                                  backing: .buffered, defer: false)
    private let server = Process()
    private let input = Pipe()
    private let output = Pipe()
    private let page = URL(string: "http://127.0.0.1:18746/")!
    private var ready = false
    private var stopping = false
    private lazy var follow = Follow(window)
    private var view: WKWebView!

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "atlas")
        #if SMOKE
        config.websiteDataStore = .nonPersistent()
        #endif
        view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        window.isReleasedWhenClosed = false
        window.title = "Codex Atlas"
        window.minSize = NSSize(width: 330, height: 400)
        window.contentView = view
        window.delegate = self
        window.appearance = NSAppearance(named: .darkAqua)
        if let area = NSScreen.main?.visibleFrame {
            window.setFrame(NSRect(x: area.maxX - 520, y: area.minY, width: 520, height: area.height), display: false)
        }
        installMenu()
        #if !SMOKE
        _ = window.setFrameUsingName("Atlas")
        window.setFrameAutosaveName("Atlas")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        #endif
        launchServer()
    }

    private func installMenu() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let sub = NSMenu(title: title)
            bar.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = sub
            return sub
        }
        let app = menu("Codex Atlas")
        app.addItem(withTitle: "隐藏 Codex Atlas", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "退出 Codex Atlas", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = menu("编辑")
        for (label, action, key) in [("撤销", "undo:", "z"), ("剪切", "cut:", "x"), ("拷贝", "copy:", "c"),
                                     ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            edit.addItem(withTitle: label, action: Selector(action), keyEquivalent: key)
        }
        let windows = menu("窗口")
        windows.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windows.addItem(withTitle: "关闭", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windows.addItem(follow.menuItem)
        NSApp.mainMenu = bar
    }

    private func launchServer() {
        // Keep the app alongside the checkout so project.json and .atlas stay in one place.
        let root = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
        var env = ProcessInfo.processInfo.environment
        let paths = [env["PATH"] ?? "/usr/bin:/bin", "/opt/homebrew/bin", "/usr/local/bin",
                     "/Applications/Codex.app/Contents/Resources",
                     "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS"]
        env["PATH"] = paths.joined(separator: ":")
        server.environment = env
        server.currentDirectoryURL = root
        server.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        server.arguments = ["node", "--no-warnings", "server.js", "--desktop"]
        server.standardInput = input
        server.standardOutput = output
        server.terminationHandler = { _ in
            DispatchQueue.main.async { self.failed() }
        }
        do { try server.run() } catch { failed(); return }

        // Wait for our own listener. Never load a different process occupying the port.
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) {
            if !self.ready { self.failed() }
        }
        let reader = output.fileHandleForReading
        DispatchQueue.global().async {
            let prefix = Data("Atlas: ".utf8)
            let data = reader.readData(ofLength: prefix.count)
            DispatchQueue.main.async {
                guard !self.stopping else { return }
                guard self.server.isRunning, data == prefix else { self.failed(); return }
                self.ready = true
                self.view.load(URLRequest(url: self.page))
                #if SMOKE
                smoke(self.view)
                #else
                self.follow.start()
                #endif
            }
        }
    }

    private func failed() {
        guard !stopping else { return }
        stopping = true
        #if SMOKE
        fatalError("Atlas server failed")
        #else
        let alert = NSAlert()
        alert.messageText = "地图服务未能运行"
        alert.informativeText = "请检查 Node.js 24 或更新版本、端口 18746 和项目配置。请保留 dist/Atlas.app 在仓库中的位置。"
        alert.runModal()
        NSApp.terminate(nil)
        #endif
    }

    private func local(_ url: URL) -> Bool {
        url.scheme == page.scheme && url.host == page.host && url.port == page.port && url.path == "/"
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if local(url), action.targetFrame?.isMainFrame == true { decisionHandler(.allow); return }
        decisionHandler(.cancel)
        guard action.navigationType == .linkActivated, action.sourceFrame.isMainFrame else { return }
        if ["https", "http"].contains(url.scheme) ||
            (url.scheme == "codex" && url.host == "threads" && UUID(uuidString: url.lastPathComponent) != nil) {
            NSWorkspace.shared.open(url)
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url, local(url),
              message.body as? String == "close" else { return }
        window.close()
    }

    func windowWillClose(_ notification: Notification) { NSApp.terminate(nil) }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        follow.prepareToQuit()
    }

    func applicationWillTerminate(_ notification: Notification) {
        stopping = true
        input.fileHandleForWriting.closeFile()
    }
}
