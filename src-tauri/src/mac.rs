//! macOS window plumbing for the notch overlay (AppKit via objc2 messages).

use std::ffi::c_void;

use objc2::{class, msg_send, runtime::AnyObject, sel};
use objc2_foundation::{NSPoint, NSRect, NSSize};
use serde_json::{json, Value};

/// NSStatusWindowLevel: above the menu bar, like the system's own status overlays.
const STATUS_WINDOW_LEVEL: isize = 25;

// NSWindowCollectionBehavior flags
const CAN_JOIN_ALL_SPACES: usize = 1 << 0;
const STATIONARY: usize = 1 << 4;
const IGNORES_CYCLE: usize = 1 << 6;
const FULL_SCREEN_AUXILIARY: usize = 1 << 8;

fn main_screen() -> *mut AnyObject {
    // SAFETY: class method without arguments; returns nil or an autoreleased NSScreen.
    unsafe { msg_send![class!(NSScreen), mainScreen] }
}

fn screen_frame(screen: *mut AnyObject) -> NSRect {
    // SAFETY: `screen` is a valid NSScreen.
    unsafe { msg_send![screen, frame] }
}

/// Screen geometry in points, including menu bar height and notch width (0 when there is none).
pub fn screen_info() -> Value {
    let screen = main_screen();
    if screen.is_null() {
        return json!({ "width": 1440.0, "height": 900.0, "menuBarHeight": 24.0, "notchWidth": 0.0 });
    }
    let frame = screen_frame(screen);
    // SAFETY: valid NSScreen receiver, documented selectors.
    let visible: NSRect = unsafe { msg_send![screen, visibleFrame] };
    let menu_bar = (frame.origin.y + frame.size.height) - (visible.origin.y + visible.size.height);
    let mut notch = 0.0;
    // SAFETY: respondsToSelector: is defined on NSObject.
    let has_aux: bool = unsafe { msg_send![screen, respondsToSelector: sel!(auxiliaryTopLeftArea)] };
    if has_aux {
        // SAFETY: selector availability checked above (macOS 12+).
        let left: NSRect = unsafe { msg_send![screen, auxiliaryTopLeftArea] };
        // SAFETY: as above.
        let right: NSRect = unsafe { msg_send![screen, auxiliaryTopRightArea] };
        if left.size.width > 0.0 && right.size.width > 0.0 {
            notch = frame.size.width - left.size.width - right.size.width;
        }
    }
    json!({
        "width": frame.size.width,
        "height": frame.size.height,
        "menuBarHeight": menu_bar.max(0.0),
        "notchWidth": notch.max(0.0),
    })
}

/// Floating, click-through, on every Space and over full-screen apps.
pub fn configure_overlay(ns_window: *mut c_void) {
    let win = ns_window as *mut AnyObject;
    if win.is_null() {
        return;
    }
    let behavior = CAN_JOIN_ALL_SPACES | STATIONARY | IGNORES_CYCLE | FULL_SCREEN_AUXILIARY;
    // SAFETY: `win` is the NSWindow Tauri created; called on the main thread from setup.
    unsafe {
        let _: () = msg_send![win, setLevel: STATUS_WINDOW_LEVEL];
        let _: () = msg_send![win, setCollectionBehavior: behavior];
        let _: () = msg_send![win, setHasShadow: false];
        let _: () = msg_send![win, setIgnoresMouseEvents: true];
    }
}

/// Centre the overlay under the top edge of the main screen, optionally animating the change.
pub fn set_overlay_frame(ns_window: *mut c_void, width: f64, height: f64, margin: f64, animate: bool) {
    let win = ns_window as *mut AnyObject;
    let screen = main_screen();
    if win.is_null() || screen.is_null() {
        return;
    }
    let frame = screen_frame(screen);
    let x = frame.origin.x + (frame.size.width - width) / 2.0;
    let y = frame.origin.y + frame.size.height - height - margin;
    let rect = NSRect::new(NSPoint::new(x, y), NSSize::new(width, height));
    // SAFETY: valid NSWindow, main thread (dispatched via run_on_main_thread).
    unsafe {
        let _: () = msg_send![win, setFrame: rect, display: true, animate: animate];
    }
}

/// Animated fade of the whole window through its animator proxy (Core Animation).
pub fn set_alpha(ns_window: *mut c_void, alpha: f64) {
    let win = ns_window as *mut AnyObject;
    if win.is_null() {
        return;
    }
    // SAFETY: valid NSWindow on the main thread; `animator` returns a proxy that accepts
    // the same messages as the window and animates them.
    unsafe {
        let proxy: *mut AnyObject = msg_send![win, animator];
        if proxy.is_null() {
            let _: () = msg_send![win, setAlphaValue: alpha];
        } else {
            let _: () = msg_send![proxy, setAlphaValue: alpha];
        }
    }
}
/// WebKit pauses rendering and throttles timers of web views whose window it considers
/// occluded. The overlay must keep tracking while the island is invisible, so opt out.
pub fn keep_webview_awake(wk_webview: *mut c_void) {
    let view = wk_webview as *mut AnyObject;
    if view.is_null() {
        return;
    }
    // SAFETY: `view` is the WKWebView Tauri created; called on the main thread. The selector
    // is SPI, so check that it exists before sending it.
    unsafe {
        let ok: bool = msg_send![view, respondsToSelector: sel!(_setWindowOcclusionDetectionEnabled:)];
        if ok {
            let _: () = msg_send![view, _setWindowOcclusionDetectionEnabled: false];
        }
    }
}