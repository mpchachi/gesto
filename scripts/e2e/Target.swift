// A tiny native AppKit app used as the "frontmost app" in end-to-end tests.
// It has a real NSTextView (with undo), a standard Edit menu and Safari-style
// "Show Next Tab / Show Previous Tab" shortcuts (⌘⇧] / ⌘⇧[). Text, shortcuts and Fn (🌐)
// presses are written to /tmp/gesto-target.json so the test script can assert on them.
import AppKit

final class Delegate: NSObject, NSApplicationDelegate, NSTextViewDelegate {
  var window: NSWindow!
  var textView: NSTextView!
  var nextTab = 0
  var prevTab = 0
  var fnDown = 0
  var fnUp = 0

  func applicationDidFinishLaunching(_ notification: Notification) {
    let menu = NSMenu()
    let appItem = NSMenuItem()
    menu.addItem(appItem)
    let appMenu = NSMenu()
    appMenu.addItem(withTitle: "Quit", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    appItem.submenu = appMenu

    let editItem = NSMenuItem()
    menu.addItem(editItem)
    let edit = NSMenu(title: "Edit")
    edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
    edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    editItem.submenu = edit

    let winItem = NSMenuItem()
    menu.addItem(winItem)
    let win = NSMenu(title: "Window")
    let next = NSMenuItem(title: "Show Next Tab", action: #selector(showNext), keyEquivalent: "]")
    next.keyEquivalentModifierMask = [.command, .shift]
    next.target = self
    let prev = NSMenuItem(title: "Show Previous Tab", action: #selector(showPrev), keyEquivalent: "[")
    prev.keyEquivalentModifierMask = [.command, .shift]
    prev.target = self
    win.addItem(next)
    win.addItem(prev)
    winItem.submenu = win
    NSApp.mainMenu = menu

    window = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 500, height: 300),
                      styleMask: [.titled, .closable], backing: .buffered, defer: false)
    window.title = "Gesto E2E target"
    textView = NSTextView(frame: window.contentView!.bounds)
    textView.isRichText = false
    textView.allowsUndo = true
    textView.delegate = self
    window.contentView = textView
    window.makeKeyAndOrderFront(nil)
    window.makeFirstResponder(textView)
    NSApp.activate(ignoringOtherApps: true)
    // Fn arrives as a modifier change (keyCode 63), exactly how dictation apps watch for it.
    NSEvent.addLocalMonitorForEvents(matching: .flagsChanged) { [weak self] e in
      if e.keyCode == 63, let self = self {
        if e.modifierFlags.contains(.function) { self.fnDown += 1 } else { self.fnUp += 1 }
        self.save()
      }
      return e
    }
    save()
  }

  @objc func showNext() { nextTab += 1; save() }
  @objc func showPrev() { prevTab += 1; save() }
  func textDidChange(_ notification: Notification) { save() }

  func save() {
    let state: [String: Any] = [
      "text": textView.string,
      "nextTab": nextTab,
      "prevTab": prevTab,
      "fnDown": fnDown,
      "fnUp": fnUp,
      "active": NSApp.isActive,
    ]
    if let data = try? JSONSerialization.data(withJSONObject: state) {
      try? data.write(to: URL(fileURLWithPath: "/tmp/gesto-target.json"))
    }
  }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = Delegate()
app.delegate = delegate
app.run()
