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
  const b = stage.getBoundingClientRect(), s = sheet.getBoundingClientRect();
  return [b.width, b.height, s.width / parseFloat(sheet.style.width),
    Math.min((b.width - 48) / parseFloat(sheet.style.width), (b.height - 48) / parseFloat(sheet.style.height))];
})()"#;

fn fitted<R: Runtime>(window: &WebviewWindow<R>, target: impl Fn(f64) -> bool) -> Result<[f64; 3]> {
    let mut last = String::new();
    for _ in 0..80 {
        let (tx, rx) = mpsc::channel();
        window.eval_with_callback(GEOMETRY, move |value| {
            let _ = tx.send(value);
        })?;
        let value = rx.recv_timeout(Duration::from_secs(3))?;
        if last != value {
            eprintln!("FIT {} native={:?} factor={:?} css={}", window.label(), window.inner_size(), window.scale_factor(), value);
            last = value.clone();
        }
        if let Ok([width, height, scale, expected]) = serde_json::from_str::<[f64; 4]>(&value) {
            if target(width) && (scale - expected).abs() < 0.003 {
                return Ok([width, height, scale]);
            }
        }
        thread::sleep(Duration::from_millis(75));
    }
    Err("WKWebView did not reach the expected page fit after native window resize".into())
}

fn check<R: Runtime>(
    first: WebviewWindow<R>,
    second: WebviewWindow<R>,
) -> Result<serde_json::Value> {
    eprintln!("initial first");
    let before = fitted(&first, |_| true)?;
    eprintln!("initial second");
    let other = fitted(&second, |_| true)?;
    let original = first.inner_size()?;
    first.set_size(PhysicalSize::new(
        original.width * 3 / 4,
        original.height * 3 / 4,
    ))?;
    eprintln!("shrink from {original:?}");
    let smaller = fitted(&first, |width| width < before[0] - 10.)?;
    first.set_size(original)?;
    eprintln!("restore to {original:?}");
    let restored = fitted(&first, |width| (width - before[0]).abs() < 1.)?;
    eprintln!("other at end");
    let untouched = fitted(&second, |_| true)?;
    eprintln!("before={before:?} other={other:?} smaller={smaller:?} restored={restored:?} untouched={untouched:?}");
    if smaller[2] >= before[2] || (restored[2] - before[2]).abs() > 0.003 || untouched != other {
        return Err(
            "Native resize did not restore the view or changed the second PDF window".into(),
        );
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
            let result =
                check(first, second).unwrap_or_else(|e| serde_json::json!({"error":e.to_string()}));
            let temporary = report.with_extension("resize.tmp");
            if std::fs::write(&temporary, result.to_string()).is_ok() {
                let _ = std::fs::rename(temporary, report.with_extension("resize.json"));
            }
        });
    });
}
