import AppKit
import WebKit

@MainActor
final class Player: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private var status: NSTextField!
    private var server: Process?
    private var readiness: URL?
    private var temp: URL?
    private var port: Int?

    func applicationDidFinishLaunching(_ notification: Notification) {
        configureMenu()
        window = NSWindow(contentRect: .init(x: 0, y: 0, width: 1140, height: 810),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.title = "SLMChess"
        window.contentMinSize = NSSize(width: 380, height: 430)
        window.collectionBehavior.insert(.fullScreenPrimary)
        window.center()
        let loading = NSView()
        status = NSTextField(labelWithString: "Starting SLMChess… First launch may take a moment.")
        status.font = .systemFont(ofSize: 16, weight: .medium)
        status.translatesAutoresizingMaskIntoConstraints = false
        loading.addSubview(status)
        NSLayoutConstraint.activate([
            status.centerXAnchor.constraint(equalTo: loading.centerXAnchor),
            status.centerYAnchor.constraint(equalTo: loading.centerYAnchor)
        ])
        window.contentView = loading
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        do { try startServer() }
        catch { showFailure(error.localizedDescription) }
    }

    private func configureMenu() {
        let menu = NSMenu(), appItem = NSMenuItem(), editItem = NSMenuItem()
        menu.addItem(appItem)
        let appMenu = NSMenu(title: "SLMChess")
        appMenu.addItem(withTitle: "About SLMChess", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit SLMChess", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        menu.addItem(editItem)
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        NSApp.mainMenu = menu
    }

    private func startServer() throws {
        guard let resources = Bundle.main.resourceURL else { throw CocoaError(.fileNoSuchFile) }
        let root = resources.appendingPathComponent("player", isDirectory: true)
        let python = resources.appendingPathComponent("python/bin/python3.12")
        let scratch = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: scratch, withIntermediateDirectories: false,
                                                attributes: [.posixPermissions: 0o700])
        temp = scratch
        let ready = scratch.appendingPathComponent("ready")
        readiness = ready
        let p = Process()
        p.executableURL = python
        p.currentDirectoryURL = root
        let entry = "import sys, runpy; sys.path.insert(0, sys.argv.pop(1)); runpy.run_path('native_server.py', run_name='__main__')"
        p.arguments = ["-I", "-B", "-c", entry, root.path, ready.path, String(getpid())]
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
        env.removeValue(forKey: "SLMCHESS_CHECKPOINTS")
        p.environment = env
        // The program does not need an open Terminal, and discarding request logs is deliberate.
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        try p.run()
        server = p
        pollReady(until: Date().addingTimeInterval(50))
    }

    private func pollReady(until cutoff: Date) {
        if let readiness, let value = try? String(contentsOf: readiness, encoding: .utf8),
           let number = Int(value), (1024...65535).contains(number),
           let url = URL(string: "http://127.0.0.1:\(number)/") {
            port = number
            web = WKWebView()
            web.navigationDelegate = self
            window.contentView = web
            web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
            return
        }
        guard server?.isRunning == true, Date() < cutoff else {
            if server?.isRunning == true { server?.terminate() }
            let detail = readiness.flatMap { try? String(contentsOf: $0.deletingPathExtension().appendingPathExtension("error"), encoding: .utf8) }
            showFailure(detail ?? "The bundled chess service did not start. Try opening SLMChess again.")
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(100)) { [weak self] in
            self?.pollReady(until: cutoff)
        }
    }

    private func showFailure(_ detail: String) {
        status.stringValue = "Couldn’t start SLMChess."
        let alert = NSAlert()
        alert.messageText = status.stringValue
        alert.informativeText = detail
        alert.addButton(withTitle: "Quit")
        alert.beginSheetModal(for: window) { _ in NSApp.terminate(nil) }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if url.scheme == "http", url.host == "127.0.0.1", url.port == port {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated, url.scheme == "https" {
                NSWorkspace.shared.open(url)
            }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        if server?.isRunning == true { server?.terminate() }
        if let temp { try? FileManager.default.removeItem(at: temp) }
    }
}

@main
struct SLMChessApp {
    @MainActor static func main() {
        let app = NSApplication.shared
        let player = Player()
        app.delegate = player
        app.setActivationPolicy(.regular)
        app.run()
    }
}
