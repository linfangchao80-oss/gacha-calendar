use tauri::{
    menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};

const MAIN_WINDOW_LABEL: &str = "main";
const TRAY_ID: &str = "main-tray";
const MENU_ID_OPEN: &str = "tray_open";
const MENU_ID_SYNC: &str = "tray_sync";
const MENU_ID_QUIT: &str = "tray_quit";
const EVENT_TRAY_SYNC: &str = "tray://sync-now";
const AUTOSTART_ARG: &str = "--autostart";

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    // Register single-instance first so duplicate launches immediately focus the running window.
    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                show_main_window(app);
            }))
            .plugin(tauri_plugin_autostart::init(
                tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                Some(vec![AUTOSTART_ARG]),
            ));
    }

    builder
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let open_item =
                MenuItem::with_id(app, MENU_ID_OPEN, "打开主界面", true, None::<&str>)?;
            let sync_item =
                MenuItem::with_id(app, MENU_ID_SYNC, "立即同步数据", true, None::<&str>)?;
            let separator = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, MENU_ID_QUIT, "退出", true, None::<&str>)?;

            let menu_items: [&dyn IsMenuItem<_>; 4] =
                [&open_item, &sync_item, &separator, &quit_item];
            let menu = Menu::with_items(app, &menu_items)?;

            let mut tray_builder = TrayIconBuilder::with_id(TRAY_ID)
                .menu(&menu)
                .tooltip("巡星历")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    MENU_ID_OPEN => {
                        show_main_window(app);
                    }
                    MENU_ID_SYNC => {
                        let _ = app.emit(EVENT_TRAY_SYNC, ());
                    }
                    MENU_ID_QUIT => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| match event {
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                    | TrayIconEvent::DoubleClick {
                        button: MouseButton::Left,
                        ..
                    } => {
                        show_main_window(tray.app_handle());
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }

            let _tray = tray_builder.build(app)?;

            // When launched via OS autostart (`--autostart`), keep window silently hidden in tray.
            let launched_from_autostart = std::env::args().any(|arg| arg == AUTOSTART_ARG);
            if !launched_from_autostart {
                show_main_window(app.handle());
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == MAIN_WINDOW_LABEL {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
