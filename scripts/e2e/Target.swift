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
  var clicks = 0
  var button: NSButton!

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
    let container = NSView(frame: NSRect(x: 0, y: 0, width: 500, height: 300))
    textView = NSTextView(frame: NSRect(x: 0, y: 70, width: 500, height: 230))
    textView.isRichText = false
    textView.allowsUndo = true
    textView.delegate = self
    container.addSubview(textView)
    // a big button for the pointer + click test
    button = NSButton(title: "Clic aquí", target: self, action: #selector(clicked))
    button.frame = NSRect(x: 150, y: 12, width: 200, height: 44)
    container.addSubview(button)
    window.contentView = container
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

  @objc func clicked() { clicks += 1; save() }
  @objc func showNext() { nextTab += 1; save() }
  @objc func showPrev() { prevTab += 1; save() }
  func textDidChange(_ notification: Notification) { save() }

  /// Button centre, normalized to the main display with a top-left origin (what the helper takes).
  func buttonCenter() -> CGPoint {
    guard let screen = NSScreen.screens.first, button != nil else { return .zero }
    let inWindow = button.convert(button.bounds, to: nil)
    let r = window.convertToScreen(inWindow)
    let f = screen.frame
    return CGPoint(x: (r.midX - f.minX) / f.width, y: (f.maxY - r.midY) / f.height)
  }

  func save() {
    let state: [String: Any] = [
      "text": textView.string,
      "nextTab": nextTab,
      "prevTab": prevTab,
      "fnDown": fnDown,
      "fnUp": fnUp,
      "clicks": clicks,
      "buttonX": buttonCenter().x,
      "buttonY": buttonCenter().y,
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
