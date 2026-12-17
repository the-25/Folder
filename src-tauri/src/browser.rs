use reqwest::Url;

fn checked_url(raw: &str) -> Result<Url, ()> {
    let url = Url::parse(raw).map_err(|_| ())?;
    if !matches!(url.scheme(), "https" | "http") || !url.has_host()
        || !url.username().is_empty() || url.password().is_some()
        || raw.chars().any(char::is_control)
    {
        return Err(());
    }
    Ok(url)
}

#[tauri::command]
pub fn open_site(url: String) -> Result<(), ()> {
    launch(&checked_url(&url)?)
}

#[cfg(windows)]
fn launch(url: &Url) -> Result<(), ()> {
    use std::ptr::null;
    #[link(name = "shell32")]
    unsafe extern "system" {
        fn ShellExecuteW(hwnd: isize, verb: *const u16, file: *const u16,
            parameters: *const u16, directory: *const u16, show: i32) -> isize;
    }
    let address: Vec<_> = url.as_str().encode_utf16().chain([0]).collect();
    let verb: Vec<_> = "open".encode_utf16().chain([0]).collect();
    // Both strings are terminated and live through this call. Never pass a command line.
    let status = unsafe { ShellExecuteW(0, verb.as_ptr(), address.as_ptr(), null(), null(), 1) };
    if status > 32 { Ok(()) } else { Err(()) }
}

#[cfg(not(windows))]
fn launch(url: &Url) -> Result<(), ()> {
    let helper = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
    std::process::Command::new(helper).arg(url.as_str()).spawn().map(|_| ()).map_err(|_| ())
}

#[test]
fn only_web_links() {
    for address in ["javascript:alert(1)", "file:///C:/", "https://a:b@example.org", "data:,test"] {
        assert!(checked_url(address).is_err());
    }
    assert_eq!(checked_url("https://example.org/a?b=1&c=2#d").unwrap().as_str(),"https://example.org/a?b=1&c=2#d");
}

