// gesto-helper — native macOS side of Gesto.
//
// A small long-running process bundled inside Gesto.app (Contents/MacOS/gesto-helper).
// It speaks newline-delimited JSON over stdin/stdout with the Tauri app:
//
//   → {"id": 1, "cmd": "permissions"}
//   ← {"id": 1, "ok": true, "result": {...}}
//   ← {"event": "screenLocked"}                      (unsolicited events)
//
// Everything here runs locally. Dictation itself is left to the user's own tool: a pinch
// holds the Fn key, which Wispr Flow, Superwhisper or macOS Dictation listen for.

import AppKit
import ApplicationServices
import AVFoundation
import Foundation

// MARK: - IO

let outQueue = DispatchQueue(label: "gesto.out")

func emit(_ object: [String: Any]) {
  outQueue.async {
    guard JSONSerialization.isValidJSONObject(object),
          let data = try? JSONSerialization.data(withJSONObject: object, options: []),
          var line = String(data: data, encoding: .utf8) else { return }
    line += "\n"
    FileHandle.standardOutput.write(line.data(using: .utf8)!)
  }
}

func reply(_ id: Any?, _ result: Any = [String: Any]()) {
  emit(["id": id ?? NSNull(), "ok": true, "result": result])
}

func fail(_ id: Any?, _ message: String) {
  emit(["id": id ?? NSNull(), "ok": false, "error": message])
}

func event(_ name: String, _ data: [String: Any] = [:]) {
  var o = data
  o["event"] = name
  emit(o)
}

// MARK: - Permissions

func authString(_ s: AVAuthorizationStatus) -> String {
  switch s {
  case .authorized: return "granted"
  case .denied: return "denied"
  case .restricted: return "restricted"
  case .notDetermined: return "notDetermined"
  @unknown default: return "unknown"
  }
}

func permissions() -> [String: Any] {
  return [
    "camera": authString(AVCaptureDevice.authorizationStatus(for: .video)),
    "microphone": authString(AVCaptureDevice.authorizationStatus(for: .audio)),
    "accessibility": AXIsProcessTrusted() ? "granted" : "notDetermined",
  ]
}

let settingsPanes: [String: String] = [
  "camera": "x-apple.systempreferences:com.apple.preference.security?Privacy_Camera",
  "microphone": "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  "speech": "x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition",
  "accessibility": "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
  "dictation": "x-apple.systempreferences:com.apple.Keyboard-Settings.extension?Dictation",
  "loginItems": "x-apple.systempreferences:com.apple.LoginItems-Settings.extension",
]

func requestPermission(_ kind: String, _ done: @escaping (String) -> Void) {
  switch kind {
  case "camera":
    AVCaptureDevice.requestAccess(for: .video) { ok in done(ok ? "granted" : "denied") }
  case "microphone":
    AVCaptureDevice.requestAccess(for: .audio) { ok in done(ok ? "granted" : "denied") }
  case "accessibility":
    let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
    let trusted = AXIsProcessTrustedWithOptions([key: true] as CFDictionary)
    done(trusted ? "granted" : "notDetermined")
  default:
    done("unknown")
  }
}

// MARK: - Keyboard

let keyCodes: [String: CGKeyCode] = [
  "return": 36, "tab": 48, "space": 49, "escape": 53, "delete": 51,
  "left": 123, "right": 124, "down": 125, "up": 126,
  "[": 33, "]": 30, "v": 9, "z": 6,
]

/// Posts a key combo like "cmd+shift+]" or "ctrl+right".
func postCombo(_ combo: String) -> Bool {
  var flags: CGEventFlags = []
  var key: CGKeyCode?
  for part in combo.lowercased().split(separator: "+").map(String.init) {
    switch part {
    case "cmd", "command": flags.insert(.maskCommand)
    case "shift": flags.insert(.maskShift)
    case "ctrl", "control": flags.insert(.maskControl)
    case "alt", "option": flags.insert(.maskAlternate)
    default: key = keyCodes[part]
    }
  }
  guard let code = key else { return false }
  // Arrow keys carry the numeric-pad/function flags when typed on a real keyboard;
  // Mission Control shortcuts only react when they are present.
  if code >= 123 && code <= 126 {
    flags.insert(.maskSecondaryFn)
    flags.insert(.maskNumericPad)
  }
  let src = CGEventSource(stateID: .hidSystemState)
  guard let down = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: true),
        let up = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: false) else { return false }
  down.flags = flags
  up.flags = flags
  down.post(tap: .cghidEventTap)
  up.post(tap: .cghidEventTap)
  return true
}

// MARK: - Text insertion

/// Describes the focused UI element through the Accessibility API.
func focusedElementInfo() -> [String: Any] {
  let system = AXUIElementCreateSystemWide()
  var focused: CFTypeRef?
  guard AXUIElementCopyAttributeValue(system, kAXFocusedUIElementAttribute as CFString, &focused) == .success,
        let element = focused, CFGetTypeID(element) == AXUIElementGetTypeID() else {
    return ["found": false]
  }
  let el = unsafeBitCast(element, to: AXUIElement.self)
  var roleRef: CFTypeRef?
  _ = AXUIElementCopyAttributeValue(el, kAXRoleAttribute as CFString, &roleRef)
  let role = (roleRef as? String) ?? ""
  var settable: DarwinBoolean = false
  _ = AXUIElementIsAttributeSettable(el, kAXValueAttribute as CFString, &settable)
  let textRoles: Set<String> = ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField", "AXWebArea"]
  return ["found": true, "role": role, "editable": settable.boolValue || textRoles.contains(role)]
}

/// Inserts text into the focused field as ONE paste operation, so the target app records a
/// single undo step (Cmd+Z removes exactly what was dictated) and nothing temporary is ever
/// typed into the document. The user's clipboard is restored right after.
func insertText(_ text: String, _ done: @escaping ([String: Any]) -> Void) {
  guard AXIsProcessTrusted() else {
    done(["inserted": false, "reason": "accessibility"])
    return
  }
  let target = focusedElementInfo()
  let pb = NSPasteboard.general
  // Snapshot every item and type on the pasteboard.
  var saved: [[NSPasteboard.PasteboardType: Data]] = []
  for item in pb.pasteboardItems ?? [] {
    var entry: [NSPasteboard.PasteboardType: Data] = [:]
    for t in item.types {
      if let d = item.data(forType: t) { entry[t] = d }
    }
    saved.append(entry)
  }
  pb.clearContents()
  let item = NSPasteboardItem()
  item.setString(text, forType: .string)
  // Tell clipboard managers this is transient: they should not record it.
  item.setString("", forType: NSPasteboard.PasteboardType("org.nspasteboard.TransientType"))
  item.setString("", forType: NSPasteboard.PasteboardType("org.nspasteboard.AutoGeneratedType"))
  pb.writeObjects([item])
  let changeAfterWrite = pb.changeCount

  _ = postCombo("cmd+v")

  DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) {
    // Only restore if nobody else touched the clipboard in the meantime.
    if pb.changeCount == changeAfterWrite {
      pb.clearContents()
      let items: [NSPasteboardItem] = saved.map { entry in
        let it = NSPasteboardItem()
        for (t, d) in entry { it.setData(d, forType: t) }
        return it
      }
      if !items.isEmpty { pb.writeObjects(items) }
    }
    var result: [String: Any] = ["inserted": true, "method": "paste"]
    result["target"] = target
    done(result)
  }
}

// MARK: - Fn key (hand off dictation to the user's own tool)

/// Presses or releases the Fn / 🌐 key. Dictation tools (Wispr Flow, Superwhisper, macOS
/// Dictation…) listen for it as a modifier change, so it is posted as a flagsChanged event.
func postFn(_ down: Bool) -> Bool {
  let src = CGEventSource(stateID: .hidSystemState)
  guard let e = CGEvent(keyboardEventSource: src, virtualKey: 63, keyDown: down) else { return false }
  e.type = .flagsChanged
  e.flags = down ? .maskSecondaryFn : []
  e.post(tap: .cghidEventTap)
  return true
}
// MARK: - Pointer

/// Moves the real cursor. x, y are 0..1 across the main display (top-left origin).
func moveCursor(_ x: Double, _ y: Double) -> Bool {
  let b = CGDisplayBounds(CGMainDisplayID())
  let p = CGPoint(x: b.origin.x + CGFloat(min(1, max(0, x))) * (b.width - 1),
                  y: b.origin.y + CGFloat(min(1, max(0, y))) * (b.height - 1))
  // A real mouse-moved event (not a warp), so hover effects and Mission Control react.
  guard let e = CGEvent(mouseEventSource: CGEventSource(stateID: .hidSystemState), mouseType: .mouseMoved,
                        mouseCursorPosition: p, mouseButton: .left) else { return false }
  e.post(tap: .cghidEventTap)
  return true
}

/// Left click where the cursor is.
func clickHere() -> Bool {
  let src = CGEventSource(stateID: .hidSystemState)
  let p = CGEvent(source: nil)?.location ?? .zero
  guard let down = CGEvent(mouseEventSource: src, mouseType: .leftMouseDown, mouseCursorPosition: p, mouseButton: .left),
        let up = CGEvent(mouseEventSource: src, mouseType: .leftMouseUp, mouseCursorPosition: p, mouseButton: .left) else { return false }
  down.post(tap: .cghidEventTap)
  up.post(tap: .cghidEventTap)
  return true
}

// MARK: - SF Symbols

/// Renders an SF Symbol to a PNG (black on transparent), used by the web UI as a CSS mask so it
/// can be tinted with any color — including the system accent color.
func symbolPNG(name: String, size: Double, weight: String) -> String? {
  let weights: [String: NSFont.Weight] = [
    "ultralight": .ultraLight, "thin": .thin, "light": .light, "regular": .regular,
    "medium": .medium, "semibold": .semibold, "bold": .bold, "heavy": .heavy,
  ]
  let config = NSImage.SymbolConfiguration(pointSize: CGFloat(size), weight: weights[weight] ?? .regular)
  guard let base = NSImage(systemSymbolName: name, accessibilityDescription: nil),
        let image = base.withSymbolConfiguration(config) else { return nil }
  let scale: CGFloat = 3
  let w = Int(ceil(image.size.width * scale))
  let h = Int(ceil(image.size.height * scale))
  guard w > 0, h > 0,
        let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8,
                                   samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                   colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  image.draw(in: NSRect(x: 0, y: 0, width: CGFloat(w), height: CGFloat(h)))
  NSGraphicsContext.restoreGraphicsState()
  guard let png = rep.representation(using: .png, properties: [:]) else { return nil }
  return png.base64EncodedString()
}

func accentHex() -> String {
  guard let c = NSColor.controlAccentColor.usingColorSpace(.sRGB) else { return "#0A84FF" }
  return String(format: "#%02X%02X%02X", Int(c.redComponent * 255), Int(c.greenComponent * 255), Int(c.blueComponent * 255))
}

func frontmostApp() -> [String: Any] {
  guard let app = NSWorkspace.shared.frontmostApplication else { return [:] }
  return ["bundleId": app.bundleIdentifier ?? "", "name": app.localizedName ?? ""]
}

func runningApps() -> [[String: Any]] {
  return NSWorkspace.shared.runningApplications
    .filter { $0.activationPolicy == .regular }
    .map { ["bundleId": $0.bundleIdentifier ?? "", "name": $0.localizedName ?? ""] }
}

// MARK: - System observers

var lastAXTrusted = false

func observeSystem() {
  let ws = NSWorkspace.shared.notificationCenter
  ws.addObserver(forName: NSWorkspace.screensDidSleepNotification, object: nil, queue: .main) { _ in event("screensSleep") }
  ws.addObserver(forName: NSWorkspace.screensDidWakeNotification, object: nil, queue: .main) { _ in event("screensWake") }
  ws.addObserver(forName: NSWorkspace.willSleepNotification, object: nil, queue: .main) { _ in event("systemSleep") }
  ws.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { _ in event("systemWake") }
  ws.addObserver(forName: NSWorkspace.sessionDidResignActiveNotification, object: nil, queue: .main) { _ in event("sessionInactive") }
  ws.addObserver(forName: NSWorkspace.sessionDidBecomeActiveNotification, object: nil, queue: .main) { _ in event("sessionActive") }
  ws.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { _ in
    event("frontmostApp", frontmostApp())
  }
  let dnc = DistributedNotificationCenter.default()
  dnc.addObserver(forName: NSNotification.Name("com.apple.screenIsLocked"), object: nil, queue: .main) { _ in event("screenLocked") }
  dnc.addObserver(forName: NSNotification.Name("com.apple.screenIsUnlocked"), object: nil, queue: .main) { _ in event("screenUnlocked") }
  NotificationCenter.default.addObserver(forName: NSColor.systemColorsDidChangeNotification, object: nil, queue: .main) { _ in
    event("accentColor", ["hex": accentHex()])
  }
  // Accessibility trust can change at any time from System Settings; poll cheaply.
  lastAXTrusted = AXIsProcessTrusted()
  Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { _ in
    let now = AXIsProcessTrusted()
    if now != lastAXTrusted {
      lastAXTrusted = now
      event("permissions", permissions())
    }
  }
}

// MARK: - Command dispatch

func handle(_ msg: [String: Any]) {
  let id = msg["id"]
  let cmd = msg["cmd"] as? String ?? ""
  switch cmd {
  case "ping":
    reply(id, ["version": "1"])
  case "permissions":
    reply(id, permissions())
  case "requestPermission":
    let kind = msg["kind"] as? String ?? ""
    requestPermission(kind) { status in
      DispatchQueue.main.async {
        reply(id, ["kind": kind, "status": status])
        event("permissions", permissions())
      }
    }
  case "openSettings":
    let pane = msg["pane"] as? String ?? ""
    if let s = settingsPanes[pane], let url = URL(string: s) {
      NSWorkspace.shared.open(url)
      reply(id)
    } else {
      fail(id, "unknownPane")
    }
  case "key":
    let combo = msg["combo"] as? String ?? ""
    guard AXIsProcessTrusted() else { return fail(id, "accessibility") }
    postCombo(combo) ? reply(id) : fail(id, "unknownKey")
  case "insertText":
    let text = msg["text"] as? String ?? ""
    insertText(text) { r in reply(id, r) }
  case "focusedElement":
    reply(id, focusedElementInfo())
  case "fn":
    guard AXIsProcessTrusted() else { return fail(id, "accessibility") }
    let down = msg["down"] as? Bool ?? true
    postFn(down) ? reply(id) : fail(id, "fn")
  case "fnTap":
    guard AXIsProcessTrusted() else { return fail(id, "accessibility") }
    _ = postFn(true)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.06) {
      postFn(false) ? reply(id) : fail(id, "fn")
    }
  case "mouseMove":
    guard AXIsProcessTrusted() else { return fail(id, "accessibility") }
    let x = msg["x"] as? Double ?? 0.5
    let y = msg["y"] as? Double ?? 0.5
    moveCursor(x, y) ? reply(id) : fail(id, "mouse")
  case "click":
    guard AXIsProcessTrusted() else { return fail(id, "accessibility") }
    clickHere() ? reply(id) : fail(id, "mouse")
  case "symbol":
    let name = msg["name"] as? String ?? ""
    let size = msg["size"] as? Double ?? 32
    let weight = msg["weight"] as? String ?? "regular"
    if let b64 = symbolPNG(name: name, size: size, weight: weight) { reply(id, ["png": b64]) } else { fail(id, "unknownSymbol") }
  case "accentColor":
    reply(id, ["hex": accentHex()])
  case "frontmostApp":
    reply(id, frontmostApp())
  case "runningApps":
    reply(id, runningApps())
  default:
    fail(id, "unknownCommand")
  }
}

// MARK: - Main

setvbuf(stdout, nil, _IONBF, 0)
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
observeSystem()

Thread.detachNewThread {
  while let line = readLine(strippingNewline: true) {
    guard let data = line.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
    DispatchQueue.main.async { handle(obj) }
  }
  // stdin closed: the app went away.
  DispatchQueue.main.async { exit(0) }
}

event("ready", ["version": "1", "accent": accentHex(), "permissions": permissions()])
app.run()
