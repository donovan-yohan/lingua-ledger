#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod watch;

use std::net::{TcpStream, ToSocketAddrs};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::ipc::CapabilityBuilder;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, PhysicalPosition, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Update, UpdaterExt};

/// The site this app shows.
struct Site(Url);
/// Ids of the apps the learner picked. Nothing else is ever looked at or passed on.
struct Picked(Arc<Mutex<Vec<String>>>);

/// `LEDGER_URL` wins when the app runs, then the address it was built with.
fn site_address() -> Url {
    let address = std::env::var("LEDGER_URL").ok().or(option_env!("LEDGER_URL").map(String::from));
    address.and_then(|value| Url::parse(&value).ok()).unwrap_or(Url::parse("http://localhost:8787").expect("a fixed address"))
}

#[tauri::command]
fn site(site: State<Site>) -> String {
    site.0.origin().ascii_serialization()
}

/// Holds the address of the site that has kept a copy of itself on this computer.
fn offline_note(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok().map(|folder| folder.join("opens-offline"))
}

#[tauri::command]
fn opens_offline(app: AppHandle, site: State<Site>) {
    if let Some(note) = offline_note(&app) {
        let _ = note.parent().map(std::fs::create_dir_all);
        let _ = std::fs::write(note, site.0.origin().ascii_serialization());
    }
}

/// Whether the site can be opened, from its server or from the copy kept here.
#[tauri::command]
async fn reachable(app: AppHandle, site: State<'_, Site>) -> Result<bool, ()> {
    let kept = offline_note(&app).and_then(|note| std::fs::read_to_string(note).ok());
    if kept.is_some_and(|address| address == site.0.origin().ascii_serialization()) {
        return Ok(true);
    }
    let host = site.0.host_str().unwrap_or_default().to_string();
    let port = site.0.port_or_known_default().unwrap_or(443);
    let answered = tauri::async_runtime::spawn_blocking(move || {
        (host.as_str(), port).to_socket_addrs().is_ok_and(|mut found| found.any(|address| TcpStream::connect_timeout(&address, Duration::from_secs(3)).is_ok()))
    });
    Ok(answered.await.unwrap_or(false))
}

#[tauri::command]
fn open_mini(app: AppHandle) {
    if let Some(mini) = app.get_webview_window("mini") {
        watch::show_quietly(&mini);
        let _ = mini.set_focus();
    }
}

/// Show the small window without taking the keyboard from whatever they are doing.
#[tauri::command]
fn offer_mini(app: AppHandle) {
    if let Some(mini) = app.get_webview_window("mini") {
        watch::show_quietly(&mini);
    }
}

#[tauri::command]
fn hide_mini(app: AppHandle) {
    if let Some(mini) = app.get_webview_window("mini") {
        watch::put_away(&mini);
    }
}

#[tauri::command]
fn drag_mini(app: AppHandle) {
    if let Some(mini) = app.get_webview_window("mini") {
        let _ = mini.start_dragging();
    }
}

#[tauri::command]
fn show_main(app: AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
}

#[tauri::command]
fn open_browser(app: AppHandle, site: State<Site>, url: String) {
    if Url::parse(&url).is_ok_and(|url| url.origin() == site.0.origin()) {
        let _ = app.opener().open_url(url, None::<&str>);
    }
}

#[tauri::command]
async fn list_apps() -> Vec<watch::Found> {
    tauri::async_runtime::spawn_blocking(watch::list).await.unwrap_or_default()
}

#[tauri::command]
fn watch_apps(picked: State<Picked>, ids: Vec<String>) {
    *picked.0.lock().expect("no one panics holding this") = ids;
}

#[tauri::command]
fn starts_with_system(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn start_with_system(app: AppHandle, on: bool) -> bool {
    let launcher = app.autolaunch();
    let _ = if on { launcher.enable() } else { launcher.disable() };
    launcher.is_enabled().unwrap_or(false)
}

/// The newest app this site offers. Only one signed with the key this app was built with is ever installed.
async fn newer(app: &AppHandle) -> Result<Option<Update>, Box<dyn std::error::Error + Send + Sync>> {
    let Some(key) = option_env!("LEDGER_UPDATE_KEY") else { return Ok(None) };
    let address = app.state::<Site>().0.join("/download/latest.json")?;
    let updater = app.updater_builder().pubkey(key).endpoints(vec![address])?.timeout(Duration::from_secs(20)).build()?;
    Ok(updater.check().await?)
}

#[tauri::command]
async fn find_update(app: AppHandle) -> Option<String> {
    newer(&app).await.ok().flatten().map(|update| update.version)
}

/// On Windows the installer closes this app and opens the new one. Elsewhere it is replaced in place.
#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    let update = newer(&app).await.map_err(|problem| problem.to_string())?.ok_or("There is no update.")?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(|problem| problem.to_string())?;
    app.restart()
}

/// These windows only ever show Lingua Ledger. Everything else belongs in a browser.
fn window<'a>(app: &'a AppHandle, label: &str, path: &str) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let ours = app.state::<Site>().0.origin();
    let (leaving, opening) = (app.clone(), app.clone());
    let outside = move |app: &AppHandle, url: &Url| {
        if matches!(url.scheme(), "http" | "https") {
            let _ = app.opener().open_url(url.as_str(), None::<&str>);
        }
    };
    WebviewWindowBuilder::new(app, label, WebviewUrl::App(format!("index.html?to={path}").into()))
        .initialization_script(include_str!("bridge.js").replace("__WATCHES__", if watch::SUPPORTED { "true" } else { "false" }))
        .background_color(tauri::window::Color(0x28, 0x1e, 0x1b, 0xff))
        .visible(false)
        // Put away in the tray, it still has to send work that waited for a connection.
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .on_navigation(move |url| {
            let local = url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost") || url.scheme() == "about";
            if local || url.origin() == ours {
                return true;
            }
            outside(&leaving, url);
            false
        })
        .on_new_window(move |url, _| {
            outside(&opening, &url);
            NewWindowResponse::Deny
        })
}

/// Bottom right, clear of the taskbar.
fn park(mini: &WebviewWindow) {
    if let (Ok(Some(screen)), Ok(size)) = (mini.primary_monitor(), mini.outer_size()) {
        let area = screen.work_area();
        let gap = (16.0 * screen.scale_factor()) as i32;
        let _ = mini.set_position(PhysicalPosition::new(
            area.position.x + area.size.width as i32 - size.width as i32 - gap,
            area.position.y + area.size.height as i32 - size.height as i32 - gap,
        ));
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_main(app.clone())))
        .plugin(tauri_plugin_autostart::Builder::new().args(["--quiet"]).build())
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Site(site_address()))
        .manage(Picked(Arc::default()))
        .invoke_handler(tauri::generate_handler![
            site, reachable, opens_offline, open_mini, offer_mini, hide_mini, drag_mini, show_main, open_browser, list_apps, watch_apps,
            starts_with_system, start_with_system, find_update, install_update
        ])
        .setup(|app| {
            let handle = app.handle();
            let origin = app.state::<Site>().0.origin().ascii_serialization();
            let mut allowed = CapabilityBuilder::new("site").local(true).remote(format!("{origin}/*")).window("main").window("mini");
            for command in [
                "site", "reachable", "opens-offline", "open-mini", "offer-mini", "hide-mini", "drag-mini", "show-main", "open-browser", "list-apps",
                "watch-apps", "starts-with-system", "start-with-system", "find-update", "install-update",
            ] {
                allowed = allowed.permission(format!("allow-{command}"));
            }
            app.add_capability(allowed)?;

            let main = window(handle, "main", "/").title("Lingua Ledger").inner_size(1100.0, 820.0).min_inner_size(380.0, 480.0).center().build()?;
            let mini = window(handle, "mini", "/mini")
                .title("Mini timer")
                .inner_size(312.0, 152.0)
                .resizable(false)
                .maximizable(false)
                .minimizable(false)
                .decorations(false)
                .shadow(false)
                .always_on_top(true)
                .visible_on_all_workspaces(true)
                .skip_taskbar(true)
                .focused(false)
                .build()?;
            watch::keep_floating(&mini);
            park(&mini);
            if !std::env::args().any(|argument| argument == "--quiet") {
                main.show()?;
            }

            let open = MenuItem::with_id(app, "open", "Open Lingua Ledger", true, None::<&str>)?;
            let timer = MenuItem::with_id(app, "timer", "Mini timer", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let mut tray = TrayIconBuilder::with_id("tray")
                .tooltip("Lingua Ledger")
                .menu(&Menu::with_items(app, &[&open, &timer, &quit])?)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show_main(app.clone()),
                    "timer" => open_mini(app.clone()),
                    _ => app.exit(0),
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_main(tray.app_handle().clone());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            watch::follow(mini, app.state::<Picked>().0.clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing puts it away in the tray, so it can still notice practice. Quit is in the tray menu.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if window.label() == "mini" {
                    hide_mini(window.app_handle().clone());
                } else {
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Lingua Ledger could not start")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show_main(_app.clone());
            }
        });
}
