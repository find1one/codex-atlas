import WebKit

@MainActor
func smoke(_ view: WKWebView) {
    let work = CGRect(x: -1440, y: 30, width: 1440, height: 850)
    let plan = layout(host: work, work: work)!
    precondition(plan.host.maxX == plan.atlas.minX && plan.atlas.maxX == work.maxX)
    precondition(plan.atlas.width == 330 && plan.host.height == plan.atlas.height)
    precondition(layout(host: plan.host, work: work)?.host == plan.host)
    let small = CGRect(x: -700, y: 60, width: 640, height: 500)
    let moved = layout(host: small, work: work)!
    precondition(moved.host.size == small.size && moved.host.maxX == moved.atlas.minX)
    precondition(layout(host: small.offsetBy(dx: -400, dy: 0), work: work)?.host.minX == -1100)
    precondition(flipY(flipY(work, primaryHeight: 900), primaryHeight: 900) == work)

    Task {
        func wait(_ expression: String) async {
            for _ in 0..<100 {
                if (try? await view.evaluateJavaScript(expression)) as? Bool == true { return }
                try? await Task.sleep(nanoseconds: 100_000_000)
            }
            let status = try? await view.evaluateJavaScript("document.getElementById('status')?.textContent")
            fatalError("Timed out: \(expression), status: \(status ?? "-")")
        }

        await wait("!!document.querySelector('.desktop #answer .katex .mfrac')")
        await wait("document.getElementById('open').href.startsWith('codex://threads/')")
        view.window?.setContentSize(NSSize(width: 330, height: 600))
        await wait("innerWidth === 330")
        await wait("""
            (() => {
              const left = document.querySelector('aside'), right = document.querySelector('article');
              const toggle = document.getElementById('toggleTree');
              if (!left.offsetWidth || left.offsetTop !== right.offsetTop) return false;
              toggle.click();
              const hidden = !left.offsetWidth;
              toggle.click();
              return hidden && left.offsetWidth > 0 && document.body.scrollWidth <= innerWidth;
            })()
            """)
        _ = try await view.evaluateJavaScript("""
            projectSettings.click();
            projectName.value = 'Saved';
            projectSave.click();
            """)
        await wait("!projectDialog.open && projectPicker.selectedOptions[0].text.startsWith('Saved')")
        _ = try await view.evaluateJavaScript("projectPicker.selectedIndex = 1; projectPicker.dispatchEvent(new Event('change'))")
        await wait("projectPicker.selectedIndex === 1 && document.getElementById('answer').textContent.includes('Second')")
        for mode in ["graph", "tree", "outline"] {
            _ = try await view.evaluateJavaScript("""
                setTimeout(() => {
                  const picker = document.getElementById('atlasView');
                  picker.value = '\(mode)';
                  picker.dispatchEvent(new Event('change'));
                }, 0);
                """)
            await wait("document.body.dataset.view === '\(mode)' && document.querySelector('#projectPicker')?.selectedIndex === 1")
            if mode == "outline" {
                await wait("document.querySelector('aside').offsetWidth > 0")
            } else {
                await wait("document.querySelector('#canvas .node')?.offsetWidth > 0")
            }
        }
        _ = try await view.evaluateJavaScript("document.getElementById('closeMap').click()")
    }
}
