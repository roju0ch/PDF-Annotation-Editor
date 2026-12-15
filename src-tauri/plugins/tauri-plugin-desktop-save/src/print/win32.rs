use super::PrintResult;
use crate::{io, windows::PrintDocument, CommandError, Result};
use tauri::{
    webview::NewWindowResponse,
    Manager, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

fn unavailable() -> CommandError {
    CommandError {
        code: "print-preview-unavailable",
        message: "Die Windows-Druckansicht konnte nicht geöffnet werden.",
    }
}

pub(crate) async fn show<R: Runtime>(
    window: WebviewWindow<R>,
    document: PrintDocument,
) -> Result<PrintResult> {
    io(move || {
        let url = Url::from_file_path(document.file.path()).map_err(|_| unavailable())?;
        let allowed = url.clone();
        // The navigation-finished event does not establish that the embedded
        // PDF viewer is ready to print. Let the viewer's own print control
        // initiate printing instead of racing its initialization with ShowPrintUI.
        // Only this private PDF may navigate here; no editor IPC capabilities.
        let preview = WebviewWindowBuilder::new(
            window.app_handle(),
            format!("print-{}", uuid::Uuid::new_v4()),
            WebviewUrl::External(url),
        )
        .title(format!(
            "Druckansicht – Druckersymbol wählen · {}",
            document.file.name
        ))
        .owner(&window)
        .map_err(|_| unavailable())?
        .on_navigation(move |next| next == &allowed)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()
        .map_err(|_| unavailable())?;
        let lease = std::sync::Mutex::new(Some(document));
        preview.on_window_event(move |event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                if let Ok(mut file) = lease.lock() {
                    file.take();
                }
            }
        });
        Ok(PrintResult { status: "preview" })
    })
    .await
}
