//! A real window resize in the unsigned macOS CI probe. No IPC endpoint or
//! test driver is included in the distributable app.
use std::{
    error::Error,
    path::PathBuf,
    sync::{mpsc, Once},
    thread,
    time::Duration,
};
use tauri::{PhysicalSize, Runtime, WebviewWindow};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

const GEOMETRY: &str = r#"(() => {
  const stage = document.querySelector('.stage'), sheet = stage?.querySelector('.sheet');
  if (!sheet) return null;
  const b = stage.getBoundingClientRect(), world = sheet.closest('.world'), layout = sheet.parentElement;
  const width = parseFloat(sheet.style.width), height = parseFloat(sheet.style.height);
  const expected = Math.min((b.width - 48) / width, (b.height - 48) / height);
  // WKWebView may return sheet bounds relative to its CSS-zoomed ancestor.
  // Check the resting layout zoom and the actual paper edges in viewport CSS pixels.
  const scale = new DOMMatrixReadOnly(getComputedStyle(world).transform).a *
    (parseFloat(getComputedStyle(layout).zoom) || 1);
  const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
  const dx = width * expected / 2, dy = height * expected / 2;
  const paper = (x, y) => sheet.contains(document.elementFromPoint(x, y));
  const edges = paper(cx - dx + 1, cy) && !paper(cx - dx - 1, cy) &&
    paper(cx + dx - 1, cy) && !paper(cx + dx + 1, cy) &&
    paper(cx, cy - dy + 1) && !paper(cx, cy - dy - 1) &&
    paper(cx, cy + dy - 1) && !paper(cx, cy + dy + 1);
  const settled = layout === world || world.style.willChange === 'auto';
  return [b.width, b.height, scale, expected, edges, settled];
})()"#;

fn fitted<R: Runtime>(
    window: &WebviewWindow<R>,
    phase: &str,
    target: impl Fn(f64, f64) -> bool,
) -> Result<[f64; 3]> {
    let mut last = String::new();
    for _ in 0..80 {
        let (tx, rx) = mpsc::channel();
        window.eval_with_callback(GEOMETRY, move |value| {
            let _ = tx.send(value);
        })?;
        last = rx.recv_timeout(Duration::from_secs(3))?;
        if let Ok((width, height, scale, expected, true, true)) =
            serde_json::from_str::<(f64, f64, f64, f64, bool, bool)>(&last)
        {
            if target(width, height) && (scale - expected).abs() < 0.003 {
                return Ok([width, height, scale]);
            }
        }
        thread::sleep(Duration::from_millis(75));
    }
    Err(format!(
        "{phase} ({}): native size {:?}, scale factor {:?}, last [CSS width, height, zoom, expected, paper edges, settled] = {last}",
        window.label(), window.inner_size(), window.scale_factor()
    ).into())
}

fn check<R: Runtime>(
    first: WebviewWindow<R>,
    second: WebviewWindow<R>,
) -> Result<serde_json::Value> {
    let before = fitted(&first, "initial first window", |_, _| true)?;
    let other = fitted(&second, "initial second window", |_, _| true)?;
    let original = first.inner_size()?;
    first.set_size(PhysicalSize::new(
        original.width * 3 / 4,
        original.height * 3 / 4,
    ))?;
    let smaller = fitted(&first, "smaller first window", |w, h| {
        w < before[0] - 10. && h < before[1]
    })?;
    first.set_size(original)?;
    let restored = fitted(&first, "restored first window", |w, h| {
        (w - before[0]).abs() < 1. && (h - before[1]).abs() < 1.
    })?;
    let untouched = fitted(&second, "second window after resize", |_, _| true)?;
    if smaller[2] >= before[2] || (restored[2] - before[2]).abs() > 0.003 || untouched != other {
        return Err(format!(
            "Native resize: first {before:?} -> {smaller:?} -> {restored:?}, second {other:?} -> {untouched:?}"
        ).into());
    }
    Ok(serde_json::json!({"before":before,"smaller":smaller,"restored":restored,"other":other}))
}

pub(super) fn start<R: Runtime>(
    first: WebviewWindow<R>,
    second: WebviewWindow<R>,
    report: PathBuf,
) {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        thread::spawn(move || {
            let result = check(first.clone(), second.clone())
                .unwrap_or_else(|e| serde_json::json!({"error":e.to_string()}));
            let temporary = report.with_extension("resize.tmp");
            if std::fs::write(&temporary, result.to_string()).is_ok() {
                let _ = std::fs::rename(temporary, report.with_extension("resize.json"));
            }
            super::clipboard::start(first, second, report);
        });
    });
}
