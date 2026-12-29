import AppKit
import ApplicationServices

// Accessibility uses top-left coordinates, measured from the primary display.
func flipY(_ rect: CGRect, primaryHeight: CGFloat) -> CGRect {
    CGRect(x: rect.minX, y: primaryHeight - rect.maxY, width: rect.width, height: rect.height)
}

func layout(host: CGRect, work: CGRect) -> (host: CGRect, atlas: CGRect)? {
    guard work.width >= 970, host.height >= 400 else { return nil }
    let width = min(610, max(330, min((host.width / 2).rounded(), work.maxX - host.maxX)))
    var target = host
    target.size.width = min(host.width, work.width - width)
    target.origin.x = min(host.minX, work.maxX - width - target.width)
    return (target, CGRect(x: target.maxX, y: host.minY, width: width, height: host.height))
}

private func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &result) == .success else { return nil }
    return result
}

private func frame(_ window: AXUIElement) -> CGRect? {
    var rect = CGRect.zero
    guard let p = attribute(window, kAXPositionAttribute), CFGetTypeID(p) == AXValueGetTypeID(),
          let s = attribute(window, kAXSizeAttribute), CFGetTypeID(s) == AXValueGetTypeID(),
          AXValueGetValue(p as! AXValue, .cgPoint, &rect.origin),
          AXValueGetValue(s as! AXValue, .cgSize, &rect.size) else { return nil }
    return rect
}

// Codex can cancel a resize if a move arrives during the same animation.
// Change one attribute per tick, preserving the original frame across both steps.
func nextFrame(from current: CGRect, to target: CGRect) -> CGRect {
    current.origin == target.origin ? target : CGRect(origin: target.origin, size: current.size)
}

private func placeStep(_ window: AXUIElement, from current: CGRect, to target: CGRect) -> CGRect? {
    var next = nextFrame(from: current, to: target)
    if current.origin != next.origin {
        guard let position = AXValueCreate(.cgPoint, &next.origin),
              AXUIElementSetAttributeValue(window, kAXPositionAttribute as CFString, position) == .success else { return nil }
    } else if current.size != next.size {
        guard let size = AXValueCreate(.cgSize, &next.size),
              AXUIElementSetAttributeValue(window, kAXSizeAttribute as CFString, size) == .success else { return nil }
    }
    return frame(window)
}

@MainActor
final class Follow: NSObject {
    private let atlas: NSWindow
    private static let title = "跟随 Codex / ChatGPT"
    let menuItem = NSMenuItem(title: Follow.title, action: #selector(toggle), keyEquivalent: "")
    private var timer: Timer?
    private var host: AXUIElement?
    private static let interval = 0.25
    private var adjustment: (before: CGRect, after: CGRect, blocked: Bool)?
    private var restoring = false
    private var onRestored: (() -> Void)?
    private var independent: CGRect?
    private var hidden = false

    init(_ window: NSWindow) {
        atlas = window
        super.init()
        menuItem.target = self
    }

    @objc private func toggle() {
        if timer == nil { start() } else { stop() }
    }

    func start() {
        guard timer == nil else { return }
        let prompt = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true]
        if AXIsProcessTrustedWithOptions(prompt as CFDictionary) {
            beginFollowing()
        } else {
            // Ask once. The user can keep using Atlas while granting access in Settings.
            menuItem.state = .mixed
            menuItem.title = Self.title + "（等待辅助功能授权）"
            timer = Timer.scheduledTimer(timeInterval: 1, target: self, selector: #selector(checkPermission),
                                         userInfo: nil, repeats: true)
        }
    }

    @objc private func checkPermission() {
        if AXIsProcessTrusted() { beginFollowing() }
    }

    private func beginFollowing() {
        timer?.invalidate()
        independent = atlas.frame
        menuItem.title = Self.title
        menuItem.state = .on
        timer = Timer.scheduledTimer(timeInterval: Self.interval, target: self, selector: #selector(update),
                                     userInfo: nil, repeats: true)
        update()
    }

    private func restore() {
        // Don't undo a manual move or a resize made after docking.
        if let host, let adjustment, frame(host) == adjustment.after,
           let intermediate = placeStep(host, from: adjustment.after, to: adjustment.before),
           intermediate != adjustment.before, intermediate == nextFrame(from: adjustment.after, to: adjustment.before) {
            restoring = true
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.interval) {
                if frame(host) == intermediate {
                    _ = placeStep(host, from: intermediate, to: adjustment.before)
                }
                self.restoring = false
                self.onRestored?()
                self.onRestored = nil
            }
        }
        adjustment = nil
        host = nil
        if hidden { atlas.orderFront(nil); hidden = false }
    }

    private func stop() {
        guard let timer else { return }
        timer.invalidate()
        self.timer = nil
        menuItem.title = Self.title
        menuItem.state = .off
        guard let independent else { return }
        self.independent = nil
        restore()
        atlas.setFrame(independent, display: true)
    }

    func prepareToQuit() -> NSApplication.TerminateReply {
        stop()
        guard restoring else { return .terminateNow }
        onRestored = { NSApp.reply(toApplicationShouldTerminate: true) }
        return .terminateLater
    }

    @objc private func update() {
        guard !restoring, NSEvent.pressedMouseButtons & 1 == 0, !atlas.styleMask.contains(.fullScreen),
              let height = NSScreen.screens.first?.frame.height else { return }
        let apps = NSWorkspace.shared.runningApplications
        guard let app = apps.first(where: { $0.bundleIdentifier == "com.openai.codex" }) ??
                        apps.first(where: { $0.bundleIdentifier == "com.openai.chat" })
        else { restore(); return }
        let element = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(element, 0.15)
        if let main = attribute(element, kAXMainWindowAttribute), CFGetTypeID(main) == AXUIElementGetTypeID() {
            if let host, !CFEqual(host, main) { restore(); return }
            host = (main as! AXUIElement)
        } else if host == nil {
            // After unminimizing, Codex may expose its window list but no main or focused window.
            // Never guess between multiple documents or move a dialog.
            let windows = attribute(element, kAXWindowsAttribute) as? [AXUIElement] ?? []
            let candidates = windows.filter {
                attribute($0, kAXSubroleAttribute) as? String == kAXStandardWindowSubrole &&
                attribute($0, kAXMinimizedAttribute) as? Bool == false
            }
            if candidates.count == 1 { host = candidates[0] }
        }
        guard let host, let current = frame(host) else { restore(); return }
        if app.isHidden || attribute(host, kAXMinimizedAttribute) as? Bool == true {
            if !hidden { atlas.orderOut(nil); hidden = true }
            return
        }
        if hidden { atlas.orderFront(nil); hidden = false }
        guard attribute(host, "AXFullScreen") as? Bool != true else { adjustment = nil; return }
        let screens = NSScreen.screens.map { flipY($0.visibleFrame, primaryHeight: height) }
        guard let work = screens.first(where: { $0.contains(CGPoint(x: current.midX, y: current.midY)) }),
              let plan = layout(host: current, work: work) else { return }
        if adjustment?.after != current { adjustment = nil }
        if plan.host != current {
            // Some hosts enforce a minimum size. Do not keep trying the same resize.
            guard adjustment?.blocked != true else { return }
            let actual = placeStep(host, from: current, to: plan.host) ?? current
            adjustment = (adjustment?.before ?? current, actual, actual != nextFrame(from: current, to: plan.host))
            if actual != plan.host { return }
        }
        let next = flipY(plan.atlas, primaryHeight: height)
        if atlas.frame != next { atlas.setFrame(next, display: true) }
    }
}
