use super::{unavailable, PrintResult};
use crate::{io, windows::PrintDocument, Result};
use std::{
    ffi::{c_char, c_int, CString},
    os::unix::ffi::OsStrExt,
    sync::mpsc,
};
use tauri::{Runtime, WebviewWindow};

extern "C" {
    fn present_pdf_print(path: *const c_char, name: *const c_char) -> c_int;
}

pub(crate) async fn show<R: Runtime>(
    window: WebviewWindow<R>,
    document: PrintDocument,
) -> Result<PrintResult> {
    let path =
        CString::new(document.file.path().as_os_str().as_bytes()).map_err(|_| unavailable())?;
    let name = CString::new(document.file.name.as_str()).map_err(|_| unavailable())?;
    let (sender, receiver) = mpsc::channel();
    window
        .run_on_main_thread(move || {
            // Both strings and the private file live through the modal AppKit operation.
            let status = unsafe { present_pdf_print(path.as_ptr(), name.as_ptr()) };
            drop(document);
            let _ = sender.send(status);
        })
        .map_err(|_| unavailable())?;
    io(move || match receiver.recv() {
        Ok(1) => Ok(PrintResult {
            status: "submitted",
        }),
        Ok(0) => Ok(PrintResult {
            status: "cancelled",
        }),
        _ => Err(unavailable()),
    })
    .await
}
