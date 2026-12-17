use std::{fs::{self, File}, io::Write, path::{Path,PathBuf}, sync::Mutex};
use tauri::{AppHandle, Manager, State, ipc::{InvokeBody, Request}};

#[derive(Default)]
pub struct Downloads(Mutex<Option<Transfer>>);

struct Transfer {
    file: Option<File>,
    path: PathBuf,
    remaining: u64,
    done: bool,
}
impl Drop for Transfer {
    fn drop(&mut self) {
        self.file.take();
        if !self.done { let _ = fs::remove_file(&self.path); }
    }
}

fn config(app: &AppHandle) -> Result<PathBuf,()> {
    Ok(app.path().app_config_dir().map_err(|_| ())?.join("download-folder.txt"))
}

fn directory(app: &AppHandle) -> Result<PathBuf,()> {
    match fs::read_to_string(config(app)?) {
        Ok(path) if !path.is_empty() => Ok(PathBuf::from(path)),
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(()),
        _ => app.path().download_dir().map_err(|_| ()),
    }
}

#[tauri::command]
pub fn download_folder(app: AppHandle) -> Result<String,()> {
    Ok(directory(&app)?.to_string_lossy().into_owned())
}

#[cfg(windows)]
fn pick(owner: isize) -> windows::core::Result<PathBuf> {
    use windows::Win32::{Foundation::HWND, System::Com::*, UI::Shell::*};
    // Run in a dedicated STA. Shell owns the dialog, the caller frees its returned string.
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let result = (|| {
            let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            dialog.SetOptions(FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR)?;
            dialog.Show(Some(HWND(owner as _)))?;
            let raw = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let value = raw.to_string();
            CoTaskMemFree(Some(raw.0.cast()));
            Ok(PathBuf::from(value?))
        })();
        CoUninitialize();
        result
    }
}

#[tauri::command]
pub async fn choose_download_folder(app: AppHandle, window: tauri::Window, reset: bool) -> Result<String,()> {
    let file = config(&app)?;
    if reset {
        if file.exists() { fs::remove_file(file).map_err(|_| ())?; }
    } else {
        #[cfg(windows)]
        {
            let owner = window.hwnd().map_err(|_| ())?.0 as isize;
            let result = tauri::async_runtime::spawn_blocking(move || pick(owner)).await.map_err(|_| ())?;
            let path = match result {
                Ok(path) => path,
                Err(e) if e.code().0 as u32 == 0x800704c7 => return download_folder(app),
                Err(_) => return Err(()),
            };
            fs::create_dir_all(file.parent().ok_or(())?).map_err(|_| ())?;
            fs::write(file,path.to_str().ok_or(())?).map_err(|_| ())?;
        }
        #[cfg(not(windows))]
        return Err(());
    }
    download_folder(app)
}

fn create(dir:&Path, name:&str, remaining:u64) -> Result<Transfer,()> {
    let path = Path::new(name);
    if path.file_name().and_then(|s|s.to_str()) != Some(name) ||
        name.contains(['/', '\\', ':', '\0']) || name.ends_with([' ','.']) {return Err(())}
    let stem=path.file_stem().and_then(|s|s.to_str()).ok_or(())?;
    let ext=path.extension().map(|s| format!(".{}",s.to_string_lossy())).unwrap_or_default();
    for i in 0..10000 {
        let target=if i==0 {dir.join(name)} else {dir.join(format!("{stem} ({i}){ext}"))};
        match File::create_new(&target) {
            Ok(file) => return Ok(Transfer {file:Some(file),path:target,remaining,done:false}),
            Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err(()),
        }
    }
    Err(())
}

#[tauri::command]
pub async fn start_download(app: AppHandle, state:State<'_,Downloads>, name:String, size:u64) -> Result<(),()> {
    let mut slot=state.0.lock().map_err(|_| ())?;
    if slot.is_some() {return Err(())}
    *slot=Some(create(&directory(&app)?,&name,size)?);
    Ok(())
}

#[tauri::command]
pub async fn download_chunk(state:State<'_,Downloads>, request:Request<'_>) -> Result<(),()> {
    let InvokeBody::Raw(bytes)=request.body() else {return Err(())};
    let mut slot=state.0.lock().map_err(|_| ())?;
    let job=slot.as_mut().ok_or(())?;
    if bytes.len() as u64 > job.remaining {return Err(())}
    job.file.as_mut().ok_or(())?.write_all(bytes).map_err(|_| ())?;
    job.remaining-=bytes.len() as u64;
    Ok(())
}

#[tauri::command]
pub async fn end_download(state:State<'_,Downloads>, cancel:bool) -> Result<String,()> {
    let mut job=state.0.lock().map_err(|_| ())?.take().ok_or(())?;
    if cancel {return Ok(String::new())}
    if job.remaining!=0 {return Err(())}
    job.file.take().ok_or(())?.sync_all().map_err(|_| ())?;
    job.done=true;
    Ok(job.path.to_string_lossy().into_owned())
}

#[test]
fn unique_files_and_cleanup() {
    let dir=std::env::temp_dir().join(format!("stash-dl-{}",std::process::id()));
    fs::create_dir(&dir).unwrap();
    assert!(create(&dir,"../a",1).is_err());
    assert!(create(&dir,"a:b",1).is_err());
    let a=create(&dir,"Тест.txt",1).unwrap();
    let b=create(&dir,"Тест.txt",1).unwrap();
    assert!(b.path.ends_with("Тест (1).txt"));
    drop((a,b));
    fs::remove_dir(dir).unwrap();
}
