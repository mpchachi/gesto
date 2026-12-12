// gesto-helper — native macOS side of Gesto.
//
// A small long-running process bundled inside Gesto.app (Contents/MacOS/gesto-helper).
// It speaks newline-delimited JSON over stdin/stdout with the Tauri app:
//
//   → {"id": 1, "cmd": "permissions"}
//   ← {"id": 1, "ok": true, "result": {...}}
//   ← {"event": "screenLocked"}                      (unsolicited events)
//
// Everything here runs locally. Speech recognition is forced on-device.

import AppKit
import ApplicationServices
import AVFoundation
import Foundation
import Speech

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

func speechAuthString(_ s: SFSpeechRecognizerAuthorizationStatus) -> String {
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
    "speech": speechAuthString(SFSpeechRecognizer.authorizationStatus()),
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
  case "speech":
    SFSpeechRecognizer.requestAuthorization { s in done(speechAuthString(s)) }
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

// MARK: - Dictation (on-device speech recognition)

final class Dictation {
  private let engine = AVAudioEngine()
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var recognizer: SFSpeechRecognizer?
  private var latest = ""
  private var finishing: (([String: Any]) -> Void)?
  private(set) var running = false

  func start(locale: String) -> String? {
    if running { return nil }
    guard SFSpeechRecognizer.authorizationStatus() == .authorized else { return "speechPermission" }
    guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else { return "microphonePermission" }
    guard let rec = SFSpeechRecognizer(locale: Locale(identifier: locale)) ?? SFSpeechRecognizer() else {
      return "unsupportedLocale"
    }
    guard rec.supportsOnDeviceRecognition else { return "onDeviceUnavailable" }
    recognizer = rec
    let req = SFSpeechAudioBufferRecognitionRequest()
    req.shouldReportPartialResults = true
    req.requiresOnDeviceRecognition = true
    if #available(macOS 13, *) { req.addsPunctuation = true }
    request = req
    latest = ""

    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    input.removeTap(onBus: 0)
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
      self?.request?.append(buffer)
      // Rough level meter for the overlay waveform.
      guard let ch = buffer.floatChannelData?[0] else { return }
      let n = Int(buffer.frameLength)
      if n == 0 { return }
      var sum: Float = 0
      var i = 0
      while i < n {
        sum += ch[i] * ch[i]
        i += 4
      }
      let rms = sqrt(sum / Float(max(1, n / 4)))
      event("level", ["value": Double(min(1, rms * 12))])
    }
    engine.prepare()
    do {
      try engine.start()
    } catch {
      input.removeTap(onBus: 0)
      return "audioEngine"
    }
    running = true
    task = rec.recognitionTask(with: req) { [weak self] result, error in
      guard let self = self else { return }
      if let r = result {
        self.latest = r.bestTranscription.formattedString
        if r.isFinal {
          self.complete()
        } else {
          event("partial", ["text": self.latest])
        }
      }
      if error != nil { self.complete() }
    }
    event("dictationStarted", ["locale": rec.locale.identifier])
    return nil
  }

  private func stopAudio() {
    if engine.isRunning { engine.stop() }
    engine.inputNode.removeTap(onBus: 0)
  }

  /// Stops listening and delivers the final transcript.
  func stop(_ done: @escaping ([String: Any]) -> Void) {
    guard running else {
      done(["text": ""])
      return
    }
    finishing = done
    stopAudio()
    request?.endAudio()
    // Safety net in case the recognizer never sends a final result.
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.complete() }
  }

  func cancel() {
    stopAudio()
    task?.cancel()
    finishing = nil
    reset()
  }

  private func complete() {
    DispatchQueue.main.async {
      guard self.running else { return }
      let text = self.latest.trimmingCharacters(in: .whitespacesAndNewlines)
      let cb = self.finishing
      self.stopAudio()
      self.task?.cancel()
      self.reset()
      event("final", ["text": text])
      cb?(["text": text])
    }
  }

  private func reset() {
    running = false
    request = nil
    task = nil
    finishing = nil
  }
}

let dictation = Dictation()

// Diagnostics / tests: transcribe an audio file with the same on-device recognizer.
var fileTask: SFSpeechRecognitionTask?

func transcribeFile(_ path: String, _ locale: String, _ done: @escaping ([String: Any]) -> Void) {
  func run() {
    guard SFSpeechRecognizer.authorizationStatus() == .authorized else {
      return done(["error": "speechPermission", "auth": speechAuthString(SFSpeechRecognizer.authorizationStatus())])
    }
    guard let rec = SFSpeechRecognizer(locale: Locale(identifier: locale)) else {
      return done(["error": "unsupportedLocale"])
    }
    let onDevice = rec.supportsOnDeviceRecognition
    let req = SFSpeechURLRecognitionRequest(url: URL(fileURLWithPath: path))
    req.requiresOnDeviceRecognition = onDevice
    req.shouldReportPartialResults = false
    var finished = false
    fileTask = rec.recognitionTask(with: req) { result, error in
      if finished { return }
      if let r = result, r.isFinal {
        finished = true
        done(["text": r.bestTranscription.formattedString, "onDevice": onDevice])
      } else if let e = error {
        finished = true
        done(["error": e.localizedDescription, "onDevice": onDevice])
      }
    }
  }
  if SFSpeechRecognizer.authorizationStatus() == .notDetermined {
    SFSpeechRecognizer.requestAuthorization { _ in DispatchQueue.main.async { run() } }
  } else {
    run()
  }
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
  case "dictationStart":
    let locale = msg["locale"] as? String ?? Locale.current.identifier
    if let err = dictation.start(locale: locale) { fail(id, err) } else { reply(id) }
  case "dictationStop":
    let insert = msg["insert"] as? Bool ?? true
    let space = msg["space"] as? Bool ?? true
    dictation.stop { r in
      let text = r["text"] as? String ?? ""
      if insert && !text.isEmpty {
        insertText(space ? text + " " : text) { ins in
          var out = ins
          out["text"] = text
          reply(id, out)
        }
      } else {
        reply(id, ["text": text, "inserted": false])
      }
    }
  case "dictationCancel":
    dictation.cancel()
    reply(id)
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
  case "transcribeFile":
    let path = msg["path"] as? String ?? ""
    let locale = msg["locale"] as? String ?? "en-US"
    transcribeFile(path, locale) { r in reply(id, r) }
  case "supportedLocales":
    let locales = SFSpeechRecognizer.supportedLocales().map { $0.identifier }.sorted()
    reply(id, locales)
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
