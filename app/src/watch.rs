//! Notices the apps the learner picked: one in front, or one with something playing.
//! What is read about any other app stays in this file and is dropped straight away.

use serde::Serialize;

#[derive(Serialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    /// `media:` and the player's Windows id, or `app:` and the program's file name.
    pub id: String,
    pub name: String,
}

/// A picked app that is in use right now.
#[cfg(windows)]
#[derive(Serialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub id: String,
    pub name: String,
    /// Whatever the player says. Some sites only give the page's own title.
    pub title: String,
    pub artist: String,
    /// None for an app that is only in front.
    pub playing: Option<bool>,
}

pub const SUPPORTED: bool = cfg!(windows);

#[cfg(windows)]
pub use on_windows::{follow, keep_floating, list, put_away, show_quietly};

#[cfg(not(windows))]
mod elsewhere {
    use super::Found;
    use std::sync::{Arc, Mutex};
    use tauri::WebviewWindow;

    pub fn list() -> Vec<Found> {
        Vec::new()
    }
    pub fn follow(_: WebviewWindow, _: Arc<Mutex<Vec<String>>>) {}
    pub fn show_quietly(mini: &WebviewWindow) {
        let _ = mini.show();
        keep_floating(mini);
    }
    pub fn put_away(mini: &WebviewWindow) {
        let _ = mini.hide();
    }

    /// macOS lets only a panel float over another app's full screen, and only one that does not activate its own app.
    #[cfg(target_os = "macos")]
    pub fn keep_floating(mini: &WebviewWindow) {
        use objc2::{ClassType, ffi::object_setClass, runtime::AnyObject};
        use objc2_app_kit::{NSFloatingWindowLevel, NSPanel, NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask};
        let shown = mini.clone();
        let _ = mini.run_on_main_thread(move || {
            let Ok(pointer) = shown.ns_window() else { return };
            // The window lives as long as the app. A panel adds no storage of its own, so its class can stand in.
            let window = unsafe {
                object_setClass(pointer.cast::<AnyObject>(), NSPanel::class());
                &*pointer.cast::<NSWindow>()
            };
            window.setStyleMask(window.styleMask() | NSWindowStyleMask::NonactivatingPanel);
            window.setLevel(NSFloatingWindowLevel);
            window.setHidesOnDeactivate(false);
            window.setCollectionBehavior(NSWindowCollectionBehavior::CanJoinAllSpaces | NSWindowCollectionBehavior::FullScreenAuxiliary);
        });
    }
    #[cfg(not(target_os = "macos"))]
    pub fn keep_floating(_: &WebviewWindow) {}
}
#[cfg(not(windows))]
pub use elsewhere::{follow, keep_floating, list, put_away, show_quietly};

#[cfg(windows)]
mod on_windows {
    use super::{Activity, Found};
    use std::collections::BTreeMap;
    use std::ffi::c_void;
    use std::path::Path;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use tauri::WebviewWindow;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager as Sessions, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
    use windows::Win32::Graphics::Dwm::{DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DwmSetWindowAttribute};
    use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
    use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx, CoTaskMemFree};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};
    use windows::Win32::UI::Shell::{FOLDERID_AppsFolder, IShellItem, KF_FLAG_DEFAULT, SHCreateItemInKnownFolder, SIGDN_NORMALDISPLAY};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GWL_EXSTYLE, GWL_STYLE, GetForegroundWindow, GetWindowLongW, GetWindowTextLengthW, GetWindowThreadProcessId, HWND_TOPMOST,
        IsWindowVisible, SW_HIDE, SW_SHOWNOACTIVATE, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SetWindowLongW, SetWindowPos, ShowWindow,
        WS_CAPTION, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW, WS_EX_WINDOWEDGE, WS_POPUP,
    };
    use windows::core::{BOOL, HSTRING, PWSTR, w};

    /// Parts of Windows that own windows but are never practice.
    const SHELL: [&str; 7] = [
        "explorer.exe", "applicationframehost.exe", "textinputhost.exe", "shellexperiencehost.exe", "searchhost.exe",
        "startmenuexperiencehost.exe", "lockapp.exe",
    ];

    fn program(window: HWND) -> Option<String> {
        unsafe {
            let mut process = 0;
            GetWindowThreadProcessId(window, Some(&mut process));
            if process == 0 || process == std::process::id() {
                return None;
            }
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?;
            let mut path = [0u16; 1024];
            let mut length = path.len() as u32;
            let read = QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut length);
            let _ = CloseHandle(handle);
            read.ok()?;
            Some(String::from_utf16_lossy(&path[..length as usize]))
        }
    }

    fn file_name(path: &str) -> String {
        Path::new(path).file_name().map(|name| name.to_string_lossy().to_lowercase()).unwrap_or_default()
    }

    /// The name a program gives itself, such as "Anki", or its file name.
    fn described(path: &str) -> String {
        let read = || unsafe {
            let file = HSTRING::from(path);
            let size = GetFileVersionInfoSizeW(&file, None);
            if size == 0 {
                return None;
            }
            let mut data = vec![0u8; size as usize];
            GetFileVersionInfoW(&file, None, size, data.as_mut_ptr().cast()).ok()?;
            let (mut found, mut length): (*mut c_void, u32) = (std::ptr::null_mut(), 0);
            if !VerQueryValueW(data.as_ptr().cast(), w!("\\VarFileInfo\\Translation"), &mut found, &mut length).as_bool() || length < 4 {
                return None;
            }
            let (language, page) = (*found.cast::<u16>(), *found.cast::<u16>().add(1));
            let key = HSTRING::from(format!("\\StringFileInfo\\{language:04x}{page:04x}\\FileDescription"));
            if !VerQueryValueW(data.as_ptr().cast(), &key, &mut found, &mut length).as_bool() || length < 2 {
                return None;
            }
            let text = String::from_utf16_lossy(std::slice::from_raw_parts(found.cast::<u16>(), length as usize - 1));
            Some(text.trim_matches(['\0', ' ']).to_string()).filter(|text| !text.is_empty())
        };
        read().unwrap_or_else(|| Path::new(path).file_stem().map(|stem| stem.to_string_lossy().into_owned()).unwrap_or_default())
    }

    /// The Start menu's name for a player.
    fn player_name(id: &HSTRING) -> String {
        let read = || unsafe {
            let item: IShellItem = SHCreateItemInKnownFolder(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, id).ok()?;
            let text = item.GetDisplayName(SIGDN_NORMALDISPLAY).ok()?;
            let name = text.to_string().ok();
            CoTaskMemFree(Some(text.0 as *const c_void));
            name
        };
        read().unwrap_or_else(|| id.to_string().trim_end_matches(".exe").to_string())
    }

    fn playing(wanted: impl Fn(&str) -> bool) -> windows::core::Result<Vec<Activity>> {
        let mut found = Vec::new();
        for session in Sessions::RequestAsync()?.join()?.GetSessions()? {
            let Ok(player) = session.SourceAppUserModelId() else { continue };
            let id = format!("media:{player}");
            if !wanted(&id) {
                continue;
            }
            let Ok(status) = session.GetPlaybackInfo().and_then(|info| info.PlaybackStatus()) else { continue };
            if !matches!(status, Status::Playing | Status::Paused | Status::Changing) {
                continue;
            }
            let about = session.TryGetMediaPropertiesAsync().and_then(|reading| reading.join()).ok();
            let text = |value: Option<windows::core::Result<HSTRING>>| value.and_then(Result::ok).map(|text| text.to_string()).unwrap_or_default();
            found.push(Activity {
                id,
                name: player_name(&player),
                title: text(about.as_ref().map(|about| about.Title())),
                artist: text(about.as_ref().map(|about| about.Artist())),
                // Changing happens between two videos, and is not a stop.
                playing: Some(status != Status::Paused),
            });
        }
        Ok(found)
    }

    unsafe extern "system" fn gather(window: HWND, into: LPARAM) -> BOOL {
        unsafe {
            let tool = GetWindowLongW(window, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0;
            if IsWindowVisible(window).as_bool() && !tool && GetWindowTextLengthW(window) > 0 {
                if let Some(path) = program(window) {
                    (*(into.0 as *mut Vec<String>)).push(path);
                }
            }
        }
        true.into()
    }

    /// Everything open that could be picked. Only read while they are choosing.
    pub fn list() -> Vec<Found> {
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let mut paths: Vec<String> = Vec::new();
        let _ = unsafe { EnumWindows(Some(gather), LPARAM(&raw mut paths as isize)) };
        let mut found = BTreeMap::new();
        for path in paths {
            let file = file_name(&path);
            if !SHELL.contains(&file.as_str()) {
                found.entry(format!("app:{file}")).or_insert_with(|| described(&path));
            }
        }
        for player in playing(|_| true).unwrap_or_default() {
            found.insert(player.id, player.name);
        }
        found.into_iter().map(|(id, name)| Found { id, name }).collect()
    }

    fn look(picked: &[String]) -> Vec<Activity> {
        let wanted = |id: &str| picked.iter().any(|one| one == id);
        let mut active = if picked.iter().any(|id| id.starts_with("media:")) { playing(wanted).unwrap_or_default() } else { Vec::new() };
        if let Some(path) = program(unsafe { GetForegroundWindow() }) {
            let id = format!("app:{}", file_name(&path));
            if wanted(&id) {
                active.push(Activity { id, name: described(&path), title: String::new(), artist: String::new(), playing: None });
            }
        }
        active
    }

    /// Tell the small window once a second what is in use. It decides how long an absence is.
    pub fn follow(mini: WebviewWindow, picked: Arc<Mutex<Vec<String>>>) {
        std::thread::spawn(move || {
            let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            let mut told = false;
            loop {
                let ids = picked.lock().expect("no one panics holding this").clone();
                if !ids.is_empty() || told {
                    let detail = serde_json::to_string(&look(&ids)).expect("plain text");
                    let _ = mini.eval(format!("window.dispatchEvent(new CustomEvent('ledger-activity', {{ detail: {detail} }}))"));
                    told = !ids.is_empty();
                }
                std::thread::sleep(Duration::from_secs(1));
            }
        });
    }

    /// Tauri hides the title bar but still claims to have one, so tiling window managers take it for an ordinary window.
    /// A tool window also stays out of Alt+Tab.
    pub fn keep_floating(mini: &WebviewWindow) {
        if let Ok(window) = mini.hwnd() {
            let window = HWND(window.0);
            unsafe {
                let style = GetWindowLongW(window, GWL_STYLE) as u32;
                SetWindowLongW(window, GWL_STYLE, ((style & !WS_CAPTION.0) | WS_POPUP.0) as i32);
                let style = GetWindowLongW(window, GWL_EXSTYLE) as u32;
                SetWindowLongW(window, GWL_EXSTYLE, ((style | WS_EX_TOOLWINDOW.0) & !(WS_EX_APPWINDOW.0 | WS_EX_WINDOWEDGE.0)) as i32);
                let round = DWMWCP_ROUND;
                let _ = DwmSetWindowAttribute(window, DWMWA_WINDOW_CORNER_PREFERENCE, (&raw const round).cast(), size_of_val(&round) as u32);
                let _ = SetWindowPos(window, None, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER);
            }
        }
    }

    /// Shown and hidden here, not through Tauri: it takes the keyboard on showing, and ignores a hide it did not show.
    pub fn put_away(mini: &WebviewWindow) {
        if let Ok(window) = mini.hwnd() {
            let _ = unsafe { ShowWindow(HWND(window.0), SW_HIDE) };
        }
    }

    pub fn show_quietly(mini: &WebviewWindow) {
        keep_floating(mini);
        if let Ok(window) = mini.hwnd() {
            let window = HWND(window.0);
            unsafe {
                let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
                let _ = SetWindowPos(window, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE);
            }
        }
    }
}
