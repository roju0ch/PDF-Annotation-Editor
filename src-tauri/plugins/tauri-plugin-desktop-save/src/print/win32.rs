use super::{unavailable, PrintResult};
use crate::{io, windows::PrintDocument, Result};
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent},
    Manager, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2_16, COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM,
};
use windows_core::Interface;

pub(crate) async fn show<R: Runtime>(
    window: WebviewWindow<R>,
    document: PrintDocument,
) -> Result<PrintResult> {
    io(move || {
        let url = Url::from_file_path(document.file.path()).map_err(|_| unavailable())?;
        let allowed = url.clone();
        let loaded = url.clone();
        // This auxiliary window has no editor IPC capabilities. Only the private
        // PDF may navigate here. Keep it visible for repeat/cancel in WebView2.
        let preview = WebviewWindowBuilder::new(
            window.app_handle(),
            format!("print-{}", uuid::Uuid::new_v4()),
            WebviewUrl::External(url),
        )
        .title(format!("Druckansicht · {}", document.file.name))
        .owner(&window)
        .map_err(|_| unavailable())?
        .on_navigation(move |next| next == &allowed)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_page_load(move |view, event| {
            if event.event() == PageLoadEvent::Finished && event.url() == &loaded {
                let _ = view.with_webview(|webview| unsafe {
                    if let Ok(core) = webview
                        .controller()
                        .CoreWebView2()
                        .and_then(|c| c.cast::<ICoreWebView2_16>())
                    {
                        // Older runtimes retain the PDF viewer's own print command.
                        let _ = core.ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM);
                    }
                });
            }
        })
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
