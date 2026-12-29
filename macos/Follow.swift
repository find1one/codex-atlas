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

private func place(_ window: AXUIElement, _ rect: CGRect) {
    var target = rect
    if let size = AXValueCreate(.cgSize, &target.size), let position = AXValueCreate(.cgPoint, &target.origin) {
        AXUIElementSetAttributeValue(window, kAXSizeAttribute as CFString, size)
        AXUIElementSetAttributeValue(window, kAXPositionAttribute as CFString, position)
    }
}

@MainActor
final class Follow: NSObject {
    private let atlas: NSWindow
    private var timer: Timer?
    private var host: AXUIElement?
    private var adjustment: (before: CGRect, after: CGRect)?
    private var independent: CGRect = .zero
    private var hidden = false

    init(_ window: NSWindow) { atlas = window }

    @objc func toggle(_ sender: NSMenuItem) {
        if timer != nil {
            stop()
            sender.state = .off
            return
        }
        let prompt = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true]
        guard AXIsProcessTrustedWithOptions(prompt as CFDictionary) else { return }
        independent = atlas.frame
        sender.state = .on
        timer = Timer.scheduledTimer(timeInterval: 0.25, target: self, selector: #selector(update),
                                     userInfo: nil, repeats: true)
        update()
    }

    private func restore() {
        // Don't undo a manual move or a resize made after docking.
        if let host, let adjustment, frame(host) == adjustment.after {
            place(host, adjustment.before)
        }
        adjustment = nil
        host = nil
        if hidden { atlas.orderFront(nil); hidden = false }
    }

    func stop() {
        guard let timer else { return }
        timer.invalidate()
        self.timer = nil
        restore()
        atlas.setFrame(independent, display: true)
    }

    @objc private func update() {
        guard NSEvent.pressedMouseButtons & 1 == 0, !atlas.styleMask.contains(.fullScreen),
              let height = NSScreen.screens.first?.frame.height else { return }
        let apps = NSWorkspace.shared.runningApplications
        guard let app = apps.first(where: { $0.bundleIdentifier == "com.openai.codex" }) ??
                        apps.first(where: { $0.bundleIdentifier == "com.openai.chat" })
        else { restore(); return }
        let element = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(element, 0.15)
        if let main = attribute(element, kAXMainWindowAttribute), CFGetTypeID(main) == AXUIElementGetTypeID() {
            if let host, !CFEqual(host, main) { restore() }
            host = (main as! AXUIElement)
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
            guard adjustment == nil else { return }
            place(host, plan.host)
            guard let actual = frame(host) else { return }
            adjustment = (current, actual)
            if actual != plan.host { return }
        }
        let next = flipY(plan.atlas, primaryHeight: height)
        if atlas.frame != next { atlas.setFrame(next, display: true) }
    }
}
