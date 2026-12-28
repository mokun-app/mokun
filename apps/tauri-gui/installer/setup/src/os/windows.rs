//! Windows integration: Start menu, uninstall entry, `mokun://`, processes.

use std::fs;
use std::io::{Read, Write};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use mokun_install::{InstallRoot, Release};
use tao::platform::windows::{IconExtWindows, WindowBuilderExtWindows, WindowExtWindows};
use tao::window::{Window, WindowBuilder};
use windows::core::{IUnknown, Interface, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND};
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
};
use windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID;
use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_DELAY_UNTIL_REBOOT};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject,
    PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
};
use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
use windows::Win32::UI::Shell::{
    IShellLinkW, SHChangeNotify, ShellLink, SHCNE_ASSOCCHANGED, SHCNF_IDLIST,
};
use windows::Win32::UI::WindowsAndMessaging::{
    MessageBoxW, IDYES, MB_ICONERROR, MB_ICONINFORMATION, MB_OK, MB_YESNO,
};
use windows_registry::CURRENT_USER;

use super::{APP_USER_MODEL_ID, PRODUCT};
use crate::jobs::InstallOptions;
use crate::Mode;

const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Mokun";
const PROTOCOL_KEY: &str = r"Software\Classes\mokun";
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
/// Marks the uninstall entry as ours (a Tauri NSIS install writes the same key without it).
const ROOT_MARKER: &str = "MokunInstallRoot";
/// In every script `packages/host/src/gui/terminal-command.ts` writes.
const TERMINAL_COMMAND_MARKER: &str = "mokun-terminal-command";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn fatal(message: &str, silent: bool) {
    if silent {
        eprintln!("mokun-setup: {message}");
    } else {
        message_box(message, MB_OK | MB_ICONERROR);
    }
}

fn message_box(
    text: &str,
    style: windows::Win32::UI::WindowsAndMessaging::MESSAGEBOX_STYLE,
) -> i32 {
    unsafe {
        MessageBoxW(
            None,
            &HSTRING::from(text),
            &HSTRING::from("Mokun Setup"),
            style,
        )
        .0
    }
}

pub fn relaunch_from_temp(exe: &Path, root: &Path, args: &[String]) -> std::io::Result<()> {
    let copy = std::env::temp_dir().join(format!("mokun-uninstall-{}.exe", std::process::id()));
    fs::copy(exe, &copy)?;
    let mut command = Command::new(&copy);
    command
        .args(args)
        .arg("--relocated")
        .arg("--root")
        .arg(root);
    command.spawn().map(|_| ())
}

fn start_menu_dir() -> Option<PathBuf> {
    dirs::data_dir().map(|d| d.join(r"Microsoft\Windows\Start Menu\Programs"))
}

fn shortcut_paths() -> Vec<PathBuf> {
    [start_menu_dir(), dirs::desktop_dir()]
        .into_iter()
        .flatten()
        .map(|d| d.join(format!("{PRODUCT}.lnk")))
        .collect()
}

/// Removes a Tauri NSIS install of Mokun, keeping the user's data.
pub fn remove_legacy_install() {
    let Ok(key) = CURRENT_USER.open(UNINSTALL_KEY) else {
        return;
    };
    if key.get_string(ROOT_MARKER).is_ok() {
        return;
    }
    let Ok(command) = key.get_string("UninstallString") else {
        return;
    };
    let uninstaller = PathBuf::from(command.trim().trim_matches('"'));
    let Some(dir) = uninstaller.parent().map(Path::to_path_buf) else {
        return;
    };
    if !uninstaller.is_file() {
        return;
    }
    stop_app(&dir);
    // `_?=` keeps NSIS from copying itself to %TEMP%, so waiting here waits for the removal.
    let status = Command::new(&uninstaller)
        .arg("/S")
        .arg(format!("_?={}", dir.display()))
        .creation_flags(CREATE_NO_WINDOW)
        .status();
    if status.is_ok() {
        let _ = fs::remove_file(&uninstaller);
        let _ = fs::remove_dir(&dir);
    }
}

fn processes_under(root: &Path) -> Vec<u32> {
    let root = root.to_string_lossy().to_lowercase();
    let mut pids = Vec::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return pids;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut ok = Process32FirstW(snapshot, &mut entry).is_ok();
        while ok {
            if entry.th32ProcessID != std::process::id() {
                if let Some(path) = image_path(entry.th32ProcessID) {
                    if path.to_lowercase().starts_with(&root) {
                        pids.push(entry.th32ProcessID);
                    }
                }
            }
            ok = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    pids
}

fn image_path(pid: u32) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buffer = [0u16; 1024];
        let mut len = buffer.len() as u32;
        let result = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut len,
        );
        let _ = CloseHandle(handle);
        result.ok()?;
        Some(String::from_utf16_lossy(&buffer[..len as usize]))
    }
}

pub fn app_running(root: &Path) -> bool {
    !processes_under(root).is_empty()
}

pub fn stop_app(root: &Path) {
    for pid in processes_under(root) {
        unsafe {
            if let Ok(handle) = OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, pid) {
                let _ = TerminateProcess(handle, 0);
                let _ = WaitForSingleObject(handle, 5000);
                let _ = CloseHandle(handle);
            }
        }
    }
}

pub fn integrate(
    root: &InstallRoot,
    release: &Release,
    setup_exe: &Path,
    payload_start: u64,
    options: &InstallOptions,
) -> Result<(), String> {
    let exe = root.stable_exe();
    let uninstaller = root.setup_exe();
    write_bare_setup(setup_exe, payload_start, &uninstaller)
        .map_err(|e| format!("{}: {e}", uninstaller.display()))?;
    register_uninstall(root, release, &exe, &uninstaller)
        .map_err(|e| format!("uninstall entry: {e}"))?;
    register_protocol(&exe).map_err(|e| format!("mokun:// handler: {e}"))?;
    if let Some(dir) = start_menu_dir() {
        create_shortcut(&exe, &dir.join(format!("{PRODUCT}.lnk")))
            .map_err(|e| format!("Start menu shortcut: {e}"))?;
    }
    if options.desktop_shortcut {
        if let Some(dir) = dirs::desktop_dir() {
            create_shortcut(&exe, &dir.join(format!("{PRODUCT}.lnk")))
                .map_err(|e| format!("desktop shortcut: {e}"))?;
        }
    }
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
    Ok(())
}

/// The uninstaller is the setup program without its payload.
fn write_bare_setup(setup_exe: &Path, payload_start: u64, target: &Path) -> std::io::Result<()> {
    let mut input = fs::File::open(setup_exe)?.take(payload_start);
    let tmp = target.with_extension("tmp");
    let mut output = fs::File::create(&tmp)?;
    std::io::copy(&mut input, &mut output)?;
    output.flush()?;
    drop(output);
    let _ = fs::remove_file(target);
    fs::rename(tmp, target)
}

fn register_uninstall(
    root: &InstallRoot,
    release: &Release,
    exe: &Path,
    uninstaller: &Path,
) -> windows_registry::Result<()> {
    let key = CURRENT_USER.create(UNINSTALL_KEY)?;
    let quoted = format!("\"{}\"", uninstaller.display());
    key.set_string("DisplayName", PRODUCT)?;
    key.set_string("DisplayVersion", &release.version)?;
    key.set_string("Publisher", PRODUCT)?;
    key.set_string("DisplayIcon", format!("{},0", exe.display()))?;
    key.set_string("InstallLocation", root.path().display().to_string())?;
    key.set_string("UninstallString", format!("{quoted} --uninstall"))?;
    key.set_string(
        "QuietUninstallString",
        format!("{quoted} --uninstall --silent"),
    )?;
    key.set_u32("NoModify", 1)?;
    key.set_u32("NoRepair", 1)?;
    key.set_u32(
        "EstimatedSize",
        (release.unpacked_size() / 1024).min(u32::MAX as u64) as u32,
    )?;
    key.set_string(ROOT_MARKER, root.path().display().to_string())
}

fn register_protocol(exe: &Path) -> windows_registry::Result<()> {
    let key = CURRENT_USER.create(PROTOCOL_KEY)?;
    key.set_string("", "URL:mokun")?;
    key.set_string("URL Protocol", "")?;
    CURRENT_USER
        .create(format!(r"{PROTOCOL_KEY}\DefaultIcon"))?
        .set_string("", format!("{},0", exe.display()))?;
    CURRENT_USER
        .create(format!(r"{PROTOCOL_KEY}\shell\open\command"))?
        .set_string("", format!("\"{}\" \"%1\"", exe.display()))
}

fn create_shortcut(target: &Path, link: &Path) -> windows::core::Result<()> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let shell_link: IShellLinkW =
            CoCreateInstance(&ShellLink, None::<&IUnknown>, CLSCTX_INPROC_SERVER)?;
        shell_link.SetPath(&HSTRING::from(target.as_os_str()))?;
        if let Some(dir) = target.parent() {
            shell_link.SetWorkingDirectory(&HSTRING::from(dir.as_os_str()))?;
        }
        shell_link.SetIconLocation(&HSTRING::from(target.as_os_str()), 0)?;
        shell_link.SetDescription(&HSTRING::from(PRODUCT))?;
        let store: IPropertyStore = shell_link.cast()?;
        store.SetValue(&PKEY_AppUserModel_ID, &PROPVARIANT::from(APP_USER_MODEL_ID))?;
        store.Commit()?;
        if let Some(dir) = link.parent() {
            let _ = fs::create_dir_all(dir);
        }
        let file: IPersistFile = shell_link.cast()?;
        file.Save(&HSTRING::from(link.as_os_str()), true)
    }
}

/// Removes everything `integrate` and the app registered, if it points at this root.
pub fn disintegrate(root: &InstallRoot) {
    for link in shortcut_paths() {
        let _ = fs::remove_file(link);
    }
    let _ = CURRENT_USER.remove_tree(UNINSTALL_KEY);
    let ours = |value: Result<String, _>| {
        value.is_ok_and(|v: String| {
            v.to_lowercase()
                .contains(&root.path().to_string_lossy().to_lowercase())
        })
    };
    if ours(
        CURRENT_USER
            .open(format!(r"{PROTOCOL_KEY}\shell\open\command"))
            .and_then(|k| k.get_string("")),
    ) {
        let _ = CURRENT_USER.remove_tree(PROTOCOL_KEY);
    }
    if let Ok(run) = CURRENT_USER.open(RUN_KEY) {
        if ours(run.get_string(PRODUCT)) {
            let _ = run.remove_value(PRODUCT);
        }
    }
    remove_terminal_command();
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
}

/// The `mokun` scripts the app writes at each start; another program's file has no marker and stays.
fn remove_terminal_command() {
    let Some(folder) = dirs::data_local_dir().map(|d| d.join("Microsoft").join("WindowsApps"))
    else {
        return;
    };
    for name in ["mokun.cmd", "mokun"] {
        let file = folder.join(name);
        if fs::read_to_string(&file).is_ok_and(|text| text.contains(TERMINAL_COMMAND_MARKER)) {
            let _ = fs::remove_file(file);
        }
    }
}

/// Chats, settings, logs and the webview profile.
pub fn remove_user_data() {
    let dirs = [
        dirs::config_dir().map(|d| d.join("mokun")),
        dirs::config_dir().map(|d| d.join(APP_USER_MODEL_ID)),
        dirs::data_local_dir().map(|d| d.join(APP_USER_MODEL_ID)),
    ];
    for dir in dirs.into_iter().flatten() {
        let _ = fs::remove_dir_all(dir);
    }
}

pub fn schedule_self_delete(exe: &Path) {
    unsafe {
        let _ = MoveFileExW(
            &HSTRING::from(exe.as_os_str()),
            PCWSTR::null(),
            MOVEFILE_DELAY_UNTIL_REBOOT,
        );
    }
}

pub fn prefers_dark() -> bool {
    CURRENT_USER
        .open(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
        .and_then(|k| k.get_u32("AppsUseLightTheme"))
        .is_ok_and(|light| light == 0)
}

pub fn decorate(builder: WindowBuilder) -> WindowBuilder {
    let builder = builder.with_undecorated_shadow(true);
    match tao::window::Icon::from_resource(1, None) {
        Ok(icon) => builder.with_window_icon(Some(icon)),
        Err(_) => builder,
    }
}

pub fn round_corners(window: &Window) {
    let preference = DWMWCP_ROUND;
    unsafe {
        let _ = DwmSetWindowAttribute(
            HWND(window.hwnd() as _),
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &preference as *const _ as *const _,
            size_of_val(&preference) as u32,
        );
    }
}

pub fn wait_for_exit(pid: u32) {
    unsafe {
        if let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
            let _ = WaitForSingleObject(handle, 60_000);
            let _ = CloseHandle(handle);
        }
    }
}

pub fn launch(exe: &Path) {
    let _ = Command::new(exe)
        .current_dir(exe.parent().unwrap_or(Path::new(".")))
        .spawn();
}

pub fn confirm_fallback(mode: Mode, _reason: &str) -> bool {
    let text = match mode {
        Mode::Uninstall => "Remove Mokun from this PC?",
        Mode::Update => "Update Mokun now?",
        Mode::Install => "Install Mokun for your user account?",
    };
    message_box(text, MB_YESNO | MB_ICONINFORMATION) == IDYES.0
}

pub fn report_fallback(mode: Mode, ok: bool) {
    let text = match (mode, ok) {
        (_, false) => "Mokun Setup could not finish. Nothing was changed.",
        (Mode::Uninstall, true) => "Mokun was removed.",
        (_, true) => "Mokun is installed.",
    };
    message_box(
        text,
        if ok {
            MB_OK | MB_ICONINFORMATION
        } else {
            MB_OK | MB_ICONERROR
        },
    );
}
