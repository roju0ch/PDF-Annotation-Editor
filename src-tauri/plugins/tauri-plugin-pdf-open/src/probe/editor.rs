//! Test-only driver for two real Tauri WebViews. Only pass/fail crosses back
//! from the DOM. All annotation data travels via the regular app commands.
use std::{
    error::Error,
    path::PathBuf,
    sync::{mpsc, Once},
    thread,
    time::Duration,
};
use tauri::{Runtime, WebviewWindow};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

fn wait<R: Runtime>(window: &WebviewWindow<R>, condition: &str) -> Result<()> {
    for _ in 0..100 {
        let (tx, rx) = mpsc::channel();
        let script = format!(
            "(() => {{
               const items = document.querySelectorAll('.annotation-list button');
               const count = items.length;
               const selected = [...items].filter(b => b.getAttribute('aria-pressed') === 'true').length;
               const status = document.querySelector('footer .edit-status')?.textContent || '';
               return {condition};
             }})()"
        );
        window.eval_with_callback(script, move |value| {
            let _ = tx.send(value);
        })?;
        if rx.recv_timeout(Duration::from_secs(3))? == "true" {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(100));
    }
    Err(format!(
        "Editor probe timed out in {} waiting for {condition}",
        window.label()
    )
    .into())
}

fn shortcut<R: Runtime>(window: &WebviewWindow<R>, key: char) -> Result<()> {
    window.eval(format!(
        "for (const type of ['keydown', 'keyup']) {{
           window.dispatchEvent(new KeyboardEvent(type, {{key:'{key}', ctrlKey:true, cancelable:true}}));
         }}"
    ))?;
    Ok(())
}

fn check_clipboard<R: Runtime>(first: &WebviewWindow<R>, second: &WebviewWindow<R>) -> Result<()> {
    wait(first, "count === 1 && !items[0].disabled")?;
    wait(second, "count === 1 && !items[0].disabled")?;
    shortcut(first, 'a')?;
    wait(first, "selected === 1")?;
    shortcut(first, 'c')?;
    wait(first, "status.includes('1 Markierung kopiert.')")?;
    shortcut(second, 'v')?;
    wait(second, "count === 2 && selected === 1 && items[1].textContent.includes('Independent fixture note')")?;
    shortcut(second, 'a')?;
    wait(second, "selected === 2")?;
    shortcut(second, 'x')?;
    wait(
        second,
        "count === 0 && status.includes('2 Markierungen ausgeschnitten.')",
    )?;
    shortcut(first, 'v')?;
    wait(
        first,
        "count === 3 && selected === 2 && items[1].textContent.includes('Probe stroke')",
    )?;
    shortcut(second, 'z')?;
    wait(second, "count === 2")?;
    wait(first, "count === 3")?;
    shortcut(first, 'z')?;
    wait(first, "count === 1")?;
    wait(second, "count === 2")?;
    Ok(())
}

// Exercise the installed engine's File/DataTransfer implementation in each
// actual editor WebView. The OS drag source itself remains a manual check.
fn insert_drop<R: Runtime>(window: &WebviewWindow<R>, action: &str, focused: &str) -> Result<()> {
    window.eval(include_str!("drop.js"))?;
    wait(
        window,
        "!!document.querySelector('dialog[open] .pdf-drop-actions')",
    )?;
    window.eval(format!(
        "[...document.querySelectorAll('.pdf-drop-actions button')].find(b => b.textContent === '{action}').click()"
    ))?;
    wait(
        window,
        &format!("document.querySelector('.view-toggle span').textContent === '{focused}' && status.includes('PDF hinzugefügt')"),
    )
}

fn undo_drop<R: Runtime>(window: &WebviewWindow<R>, original_count: usize) -> Result<()> {
    shortcut(window, 'z')?;
    wait(
        window,
        &format!("document.querySelectorAll('.sheet').length === {original_count} && !status.includes('Verarbeitung')"),
    )
}

// Exercise real WebKitGTK, including its default user agent and display scale.
#[cfg(target_os = "linux")]
fn check_zoom<R: Runtime>(window: &WebviewWindow<R>) -> Result<()> {
    wait(
        window,
        r#"!!document.querySelector('.detail-layer[data-rendering="false"] .raster-tile')"#,
    )?;
    window.eval(
        r#"(() => {
          const stage = document.querySelector('.stage');
          const box = stage.getBoundingClientRect();
          const scale = Number(stage.querySelector('.raster-tile').dataset.scale) / devicePixelRatio;
          stage.dispatchEvent(new WheelEvent('wheel', {
            ctrlKey: true, bubbles: true, cancelable: true,
            clientX: box.x + box.width / 2, clientY: box.y + box.height / 2,
            deltaY: -Math.log(1.94 / scale) / 0.002
          }));
        })()"#,
    )?;
    wait(
        window,
        r#"(() => {
          const world = document.querySelector('.world');
          const tiles = [...world.querySelectorAll('.raster-tile')];
          return world.style.willChange === 'auto' &&
            new DOMMatrixReadOnly(getComputedStyle(world).transform).a === 1 &&
            !world.querySelector('[data-rendering="true"]') && tiles.length > 0 &&
            tiles.every(t => Math.abs(Number(t.dataset.scale) - 1.94 * devicePixelRatio) < 0.001);
        })()"#,
    )
}

fn check_editor<R: Runtime>(first: &WebviewWindow<R>, second: &WebviewWindow<R>) -> Result<()> {
    #[cfg(target_os = "linux")]
    check_zoom(first)?;
    check_clipboard(first, second)?;
    first.eval("document.querySelector('[aria-label=\"Nächste Seite\"]').click()")?;
    wait(
        first,
        "document.querySelector('.view-toggle span').textContent === '2/3'",
    )?;
    insert_drop(first, "Nach der aktuellen Seite einfügen", "3/5")?;
    // Both imports have identical tag keys and an OCG with the same name.
    insert_drop(first, "Nach der aktuellen Seite einfügen", "4/7")?;
    undo_drop(first, 5)?;
    undo_drop(first, 3)?;
    insert_drop(first, "Am Ende anhängen", "4/5")?;
    undo_drop(first, 3)?;
    insert_drop(second, "Am Ende anhängen", "2/3")?;
    undo_drop(second, 1)?;
    wait(second, "count === 2")
}

pub(super) fn start<R: Runtime>(
    first: WebviewWindow<R>,
    second: WebviewWindow<R>,
    report: PathBuf,
) {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        thread::spawn(move || {
            let result = check_editor(&first, &second)
                .map(|_| serde_json::json!({"passed":true}))
                .unwrap_or_else(|e| serde_json::json!({"error":e.to_string()}));
            let temporary = report.with_extension("editor.tmp");
            if std::fs::write(&temporary, result.to_string()).is_ok() {
                let _ = std::fs::rename(temporary, report.with_extension("editor.json"));
            }
        });
    });
}
