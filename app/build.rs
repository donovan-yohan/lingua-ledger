fn main() {
    println!("cargo:rerun-if-env-changed=LEDGER_URL");
    // Naming the commands makes each one refuse any page that was not given permission.
    let commands = &[
        "site", "reachable", "open_mini", "offer_mini", "hide_mini", "drag_mini", "show_main", "open_browser",
        "list_apps", "watch_apps", "starts_with_system", "start_with_system",
    ];
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(commands)))
        .expect("the app could not be prepared");
}
