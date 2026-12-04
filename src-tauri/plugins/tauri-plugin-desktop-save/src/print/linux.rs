use super::{unavailable, PrintResult};
use crate::{io, windows::PrintDocument, Result};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::{collections::HashMap, fs::File};
use tauri::{Runtime, WebviewWindow};
use zbus::{
    blocking::{Connection, Proxy},
    zvariant::{Fd, OwnedObjectPath, OwnedValue, Value},
};

pub(crate) async fn show<R: Runtime>(
    window: WebviewWindow<R>,
    document: PrintDocument,
) -> Result<PrintResult> {
    let parent = match window.window_handle().map(|handle| handle.as_raw()) {
        Ok(RawWindowHandle::Xlib(handle)) => format!("x11:{:x}", handle.window),
        Ok(RawWindowHandle::Xcb(handle)) => format!("x11:{:x}", handle.window.get()),
        _ => String::new(), // The portal also supports an unparented dialog on Wayland.
    };
    io(move || {
        let file = File::open(document.file.path()).map_err(|_| unavailable())?;
        let bus = Connection::session().map_err(|_| unavailable())?;
        let sender = bus
            .unique_name()
            .ok_or_else(unavailable)?
            .as_str()
            .trim_start_matches(':')
            .replace('.', "_");
        let token = format!("print_{}", uuid::Uuid::new_v4().simple());
        let path = format!("/org/freedesktop/portal/desktop/request/{sender}/{token}");
        let service = "org.freedesktop.portal.Desktop";
        // Subscribe before Print so an immediate response cannot be missed.
        let request = Proxy::new(
            &bus,
            service,
            path.as_str(),
            "org.freedesktop.portal.Request",
        )
        .map_err(|_| unavailable())?;
        let mut responses = request
            .receive_signal("Response")
            .map_err(|_| unavailable())?;
        let portal = Proxy::new(
            &bus,
            service,
            "/org/freedesktop/portal/desktop",
            "org.freedesktop.portal.Print",
        )
        .map_err(|_| unavailable())?;
        let options = HashMap::from([("handle_token", Value::from(token.as_str()))]);
        // No PreparePrint token: the portal must show the user's print dialog.
        let handle: OwnedObjectPath = portal
            .call(
                "Print",
                &(parent, &document.file.name, Fd::from(&file), options),
            )
            .map_err(|_| unavailable())?;
        if handle.as_str() != path {
            return Err(unavailable());
        }
        let response = responses.next().ok_or_else(unavailable)?;
        let (code, _): (u32, HashMap<String, OwnedValue>) =
            response.body().deserialize().map_err(|_| unavailable())?;
        match code {
            0 => Ok(PrintResult {
                status: "submitted",
            }),
            1 => Ok(PrintResult {
                status: "cancelled",
            }),
            _ => Err(unavailable()),
        }
    })
    .await
}
