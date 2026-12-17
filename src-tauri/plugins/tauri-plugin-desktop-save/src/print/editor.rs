//! WebView2 browser commands run before the editor's DOM key handler.
use tauri::{Runtime, Webview};
use webview2_com::{
    take_pwstr, AcceleratorKeyPressedEventHandler, ContextMenuRequestedEventHandler,
    Microsoft::Web::WebView2::Win32::*,
};
use ::windows::{
    core::{w, Interface, Result, PWSTR},
    Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CONTROL, VK_MENU, VK_P, VK_SHIFT},
};

pub(crate) fn guard_editor<R: Runtime>(view: Webview<R>) {
    // The separate print-* viewer must retain its own PDF print commands.
    if view.label() != "main" && !view.label().starts_with("pdf-") {
        return;
    }
    if let Err(error) = view.with_webview(|webview| {
        if let Err(error) = install(&webview.controller()) {
            eprintln!("WebView2 editor print protection failed: {error}");
        }
    }) {
        eprintln!("Cannot access the editor WebView2 controller: {error}");
    }
}

fn install(controller: &ICoreWebView2Controller) -> Result<()> {
    // Both handlers live with this controller. Neither captures a WebView.
    unsafe {
        let mut token = 0;
        controller.add_AcceleratorKeyPressed(
            &AcceleratorKeyPressedEventHandler::create(Box::new(|sender, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let mut key = 0;
                args.VirtualKey(&mut key)?;
                if key != u32::from(VK_P.0)
                    || GetKeyState(VK_CONTROL.0.into()) >= 0
                    || GetKeyState(VK_MENU.0.into()) < 0
                {
                    return Ok(());
                }

                // Suppress only browser handling (including Ctrl+Shift+P).
                // Handled=true would also swallow the DOM event.
                if args
                    .cast::<ICoreWebView2AcceleratorKeyPressedEventArgs2>()
                    .and_then(|event| event.SetIsBrowserAcceleratorKeyEnabled(false))
                    .is_ok()
                {
                    return Ok(());
                }

                // Older runtimes lack EventArgs2. Consume the native event
                // first, then invoke the same guarded menu once on key-down.
                args.SetHandled(true)?;
                let mut status = COREWEBVIEW2_PHYSICAL_KEY_STATUS::default();
                args.PhysicalKeyStatus(&mut status)?;
                if !status.WasKeyDown.as_bool()
                    && !status.IsKeyReleased.as_bool()
                    && GetKeyState(VK_SHIFT.0.into()) >= 0
                {
                    if let Some(sender) = sender {
                        sender.CoreWebView2()?.ExecuteScript(
                            w!("document.getElementById('print-document')?.click()"),
                            None,
                        )?;
                    }
                }
                Ok(())
            })),
            &mut token,
        )?;

        let core = controller.CoreWebView2()?;
        let menu = core.cast::<ICoreWebView2_11>().and_then(|view| {
            view.add_ContextMenuRequested(
                &ContextMenuRequestedEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        if args.MenuItems().and_then(remove_print).is_err() {
                            args.SetHandled(true)?;
                        }
                    }
                    Ok(())
                })),
                &mut token,
            )
        });
        if menu.is_err() {
            // No item-level filtering on legacy WebView2. This setting
            // affects browser menus only, not the editor's annotation menu.
            core.Settings()?.SetAreDefaultContextMenusEnabled(false)?;
        }
        Ok(())
    }
}

fn remove_print(items: ICoreWebView2ContextMenuItemCollection) -> Result<()> {
    unsafe {
        let mut count = 0;
        items.Count(&mut count)?;
        for index in (0..count).rev() {
            let item = items.GetValueAtIndex(index)?;
            let mut name = PWSTR::null();
            item.Name(&mut name)?;
            // Name is the non-localized command, unlike Label.
            if take_pwstr(name) == "print" {
                items.RemoveValueAtIndex(index)?;
            } else {
                let mut kind = COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND::default();
                item.Kind(&mut kind)?;
                if kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SUBMENU {
                    remove_print(item.Children()?)?;
                }
            }
        }
        Ok(())
    }
}
