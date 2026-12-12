//! Gesto â€” Tauri shell.
//!
//! The Rust side is deliberately thin:
//! * menu-bar app (no Dock icon) with a tray icon that reflects the state,
//! * a supervised native helper process (Swift) for everything macOS-specific,
//! * native window plumbing for the notch overlay.
//!
//! All gesture logic lives in the web layer (src/engine), all OS integration in helper/main.swift.

use std::{
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{ChildStdin, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};

use serde_json::{json, Value};
use tauri::{
    image::Image,
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{TrayIcon, TrayIconBuilder},
    AppHandle, Emitter, Manager, RunEvent, State, WindowEvent, Wry,
};

#[cfg(target_os = "macos")]
mod mac;

const TRAY_IDLE: &[u8] = include_bytes!("../icons/tray/idle.png");
const TRAY_HAND: &[u8] = include_bytes!("../icons/tray/hand.png");
const TRAY_DICTATING: &[u8] = include_bytes!("../icons/tray/dictating.png");
const TRAY_PAUSED: &[u8] = include_bytes!("../icons/tray/paused.png");

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ native helper â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

#[derive(Default)]
struct Helper {
    stdin: Mutex<Option<ChildStdin>>,
}

fn helper_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let p = exe.parent()?.join("gesto-helper");
    p.exists().then_some(p)
}

/// Keeps the helper alive: restarts it with backoff if it ever exits.
fn supervise_helper(app: AppHandle, helper: Arc<Helper>) {
    thread::spawn(move || {
        let Some(path) = helper_path() else {
            eprintln!("[gesto] native helper not found next to the executable; running without OS integration");
            let _ = app.emit("helper", json!({ "event": "unavailable" }));
            return;
        };
        let mut backoff = 1u64;
        loop {
            match Command::new(&path)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::inherit())
                .spawn()
            {
                Ok(mut child) => {
                    let stdout = child.stdout.take();
                    if let Ok(mut guard) = helper.stdin.lock() {
                        *guard = child.stdin.take();
                    }
                    if let Some(stdout) = stdout {
                        for line in BufReader::new(stdout).lines() {
                            let Ok(line) = line else { break };
                            if let Ok(v) = serde_json::from_str::<Value>(&line) {
                                let _ = app.emit("helper", v);
                                backoff = 1;
                            }
                        }
                    }
                    let _ = child.wait();
                    if let Ok(mut guard) = helper.stdin.lock() {
                        *guard = None;
                    }
                    let _ = app.emit("helper", json!({ "event": "exited" }));
                }
                Err(e) => eprintln!("[gesto] failed to start helper: {e}"),
            }
            thread::sleep(Duration::from_secs(backoff));
            backoff = (backoff * 2).min(30);
        }
    });
}

#[tauri::command]
fn helper_send(helper: State<'_, Arc<Helper>>, msg: Value) -> Result<(), String> {
    let mut guard = helper.stdin.lock().map_err(|e| e.to_string())?;
    let stdin = guard.as_mut().ok_or_else(|| "helper not running".to_string())?;
    writeln!(stdin, "{msg}").map_err(|e| e.to_string())?;
    stdin.flush().map_err(|e| e.to_string())
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ tray â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

struct TrayHandles {
    tray: TrayIcon<Wry>,
    status: MenuItem<Wry>,
    pause: CheckMenuItem<Wry>,
}

#[tauri::command]
fn set_tray_state(handles: State<'_, TrayHandles>, state: String, paused: bool) -> Result<(), String> {
    let (bytes, label) = match (paused, state.as_str()) {
        (true, _) => (TRAY_PAUSED, "Gesto estÃ¡ en pausa"),
        (_, "dictating") => (TRAY_DICTATING, "Dictandoâ€¦"),
        (_, "hand") => (TRAY_HAND, "Mano detectada"),
        (_, "off") => (TRAY_PAUSED, "CÃ¡mara apagada"),
        _ => (TRAY_IDLE, "Gesto estÃ¡ activo"),
    };
    let img = Image::from_bytes(bytes).map_err(|e| e.to_string())?;
    handles.tray.set_icon(Some(img)).map_err(|e| e.to_string())?;
    handles.tray.set_icon_as_template(true).map_err(|e| e.to_string())?;
    handles.status.set_text(label).map_err(|e| e.to_string())?;
    handles.pause.set_checked(paused).map_err(|e| e.to_string())?;
    Ok(())
}

fn build_tray(app: &AppHandle) -> tauri::Result<TrayHandles> {
    let status = MenuItem::with_id(app, "status", "Gesto estÃ¡ activo", false, None::<&str>)?;
    let pause = CheckMenuItem::with_id(app, "pause", "Pausar Gesto", true, false, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Ajustesâ€¦", true, Some("CmdOrCtrl+,"))?;
    let tutorial = MenuItem::with_id(app, "tutorial", "Practicar gestos", true, None::<&str>)?;
    let updates = MenuItem::with_id(app, "updates", "Buscar actualizacionesâ€¦", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Salir de Gesto", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &status,
            &PredefinedMenuItem::separator(app)?,
            &pause,
            &tutorial,
            &settings,
            &updates,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    let tray = TrayIconBuilder::with_id("gesto")
        .icon(Image::from_bytes(TRAY_IDLE)?)
        .icon_as_template(true)
        .tooltip("Gesto")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "pause" => {
                let _ = app.emit("tray", json!({ "action": "togglePause" }));
            }
            "settings" => show_main_window(app, Some("settings")),
            "tutorial" => show_main_window(app, Some("tutorial")),
            "updates" => {
                show_main_window(app, Some("about"));
                let _ = app.emit("tray", json!({ "action": "checkUpdates" }));
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(TrayHandles { tray, status, pause })
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ windows â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

fn show_main_window(app: &AppHandle, route: Option<&str>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        if let Some(r) = route {
            let _ = app.emit_to("main", "navigate", r);
        }
    }
}

#[tauri::command]
fn show_main(app: AppHandle, route: Option<String>) {
    show_main_window(&app, route.as_deref());
}

#[tauri::command]
fn hide_main(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
}

/// Resizes the overlay, keeping it centred under the top edge (the notch) of the main screen.
/// On macOS the resize is a native animated frame change, so vibrancy follows smoothly.
#[tauri::command]
fn overlay_frame(app: AppHandle, width: f64, height: f64, animate: bool, margin: Option<f64>) {
    let margin = margin.unwrap_or(0.0);
    let Some(w) = app.get_webview_window("overlay") else { return };
    #[cfg(target_os = "macos")]
    {
        let win = w.clone();
        let _ = app.run_on_main_thread(move || {
            if let Ok(ns) = win.ns_window() {
                mac::set_overlay_frame(ns, width, height, margin, animate);
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = animate;
        let _ = w.set_size(tauri::LogicalSize::new(width, height));
        if let Ok(Some(m)) = w.primary_monitor() {
            let scale = m.scale_factor();
            let mw = m.size().width as f64 / scale;
            let _ = w.set_position(tauri::LogicalPosition::new((mw - width) / 2.0, margin));
        }
    }
}

/// Fades the whole overlay window (native, so vibrancy fades with the content).
#[tauri::command]
fn overlay_alpha(app: AppHandle, alpha: f64) {
    let Some(w) = app.get_webview_window("overlay") else { return };
    #[cfg(target_os = "macos")]
    {
        let win = w.clone();
        let _ = app.run_on_main_thread(move || {
            if let Ok(ns) = win.ns_window() {
                mac::set_alpha(ns, alpha);
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (w, alpha);
    }
}

#[tauri::command]
fn screen_info(app: AppHandle) -> Value {
    #[cfg(target_os = "macos")]
    {
        let _ = &app;
        mac::screen_info()
    }
    #[cfg(not(target_os = "macos"))]
    {
        let size = app
            .primary_monitor()
            .ok()
            .flatten()
            .map(|m| {
                let s = m.scale_factor();
                (m.size().width as f64 / s, m.size().height as f64 / s)
            })
            .unwrap_or((1440.0, 900.0));
        json!({ "width": size.0, "height": size.1, "menuBarHeight": 0.0, "notchWidth": 0.0 })
    }
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ run â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let helper = Arc::new(Helper::default());

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(helper.clone())
        .invoke_handler(tauri::generate_handler![
            helper_send,
            set_tray_state,
            show_main,
            hide_main,
            overlay_frame,
            overlay_alpha,
            screen_info,
            quit
        ])
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let handles = build_tray(app.handle())?;
            app.manage(handles);

            if let Some(overlay) = app.get_webview_window("overlay") {
                let _ = overlay.set_ignore_cursor_events(true);
                #[cfg(target_os = "macos")]
                if let Ok(ns) = overlay.ns_window() {
                    mac::configure_overlay(ns);
                }
            }

            supervise_helper(app.handle().clone(), helper.clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing Settings only hides it: Gesto keeps living in the menu bar.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                    let _ = window.emit_to("main", "main:hidden", ());
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Gesto");

    app.run(|_app, event| {
        if let RunEvent::ExitRequested { api, code, .. } = event {
            // Only an explicit quit (code set) ends the app; hiding windows never does.
            if code.is_none() {
                api.prevent_exit();
            }
        }
    });
}
