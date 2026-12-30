"""Exercise native PDF delivery into two actual desktop Tauri windows.

The optional native-window-tests build reports native/React state for synthetic
PDFs, exercises the clipboard and DOM file drops in both windows and resizes
one on macOS. This verifier does not automate Accessibility, fake a successful
window, or expose a production command channel. The diagnostic executable is
built separately from the regular installers.
"""

import errno
import json
import os
import pathlib
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unicodedata


def escaped(value):
    return str(value).replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def read_report(path):
    # The native probe publishes snapshots by renaming a temporary file.
    # Windows can briefly deny access during replacement. Bound the wait to
    # half a second and preserve the original error for a persistent denial.
    retries = 10 if sys.platform == "win32" else 0
    while True:
        try:
            contents = path.read_text(encoding="utf-8")
            break
        except PermissionError as error:
            if error.errno != errno.EACCES or not retries:
                raise
            retries -= 1
            time.sleep(0.05)
    return json.loads(contents)


def one_page_pdf(path):
    """Independent minimal PDF writer; the real app still uses its own importer."""
    stream = b"0.2 0.4 0.8 rg 40 40 120 100 re f\n"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << >> /Contents 4 0 R /Annots [5 0 R] >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"endstream",
        b"<< /Type /Annot /Subtype /Ink /Rect [30 40 85 95] /InkList [[32 42 83 93]] /C [1 0 0] /Contents (Probe stroke) >>",
    ]
    output = bytearray(b"%PDF-1.7\n")
    offsets = []
    for index, item in enumerate(objects, start=1):
        offsets.append(len(output))
        output.extend(str(index).encode() + b" 0 obj\n" + item + b"\nendobj\n")
    xref = len(output)
    output.extend(b"xref\n0 6\n0000000000 65535 f \n")
    for offset in offsets:
        output.extend(f"{offset:010d} 00000 n \n".encode())
    output.extend(f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    path.write_bytes(output)


def command(*args, **kwargs):
    result = subprocess.run(args, capture_output=True, text=True, timeout=30, **kwargs)
    if result.returncode:
        raise RuntimeError(
            f"{args[0]} exited with {result.returncode}: "
            + (result.stderr or result.stdout).strip()[-6000:]
        )
    return result.stdout + result.stderr


def cleanup_processes(app, pids):
    # Only terminate a process observed in our report and still executing our
    # exact probe bundle. Never use killall or affect another PDF application.
    prefix = str(app / "Contents/MacOS") + "/"
    for pid in pids:
        if not isinstance(pid, int) or pid <= 1:
            continue
        result = subprocess.run(
            ["ps", "-p", str(pid), "-o", "command="], capture_output=True, text=True
        )
        if result.returncode or prefix not in result.stdout:
            continue
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            continue
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                break
            time.sleep(0.1)
        else:
            current = subprocess.run(
                ["ps", "-p", str(pid), "-o", "command="], capture_output=True, text=True
            )
            if current.returncode == 0 and prefix in current.stdout:
                try:
                    os.kill(pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass


def owned_processes(app):
    """Also find our own hung/crashed-before-report launch for safe cleanup."""
    prefix = str(app / "Contents/MacOS") + "/"
    result = subprocess.run(
        ["ps", "-ax", "-o", "pid=,command="], capture_output=True, text=True
    )
    found = set()
    for line in result.stdout.splitlines():
        parts = line.strip().split(None, 1)
        if len(parts) == 2 and parts[0].isdigit() and prefix in parts[1]:
            found.add(int(parts[0]))
    return found


def windows_print_shortcut(pid, names, wait_for):
    """Exercise WebView2 with Win32 input, never dispatch a DOM KeyboardEvent."""
    import ctypes
    from ctypes import wintypes

    user = ctypes.WinDLL("user32")
    user.GetForegroundWindow.restype = wintypes.HWND
    window = wintypes.HWND(user.GetForegroundWindow())
    owner = wintypes.DWORD()
    title = ctypes.create_unicode_buffer(512)
    user.GetWindowThreadProcessId(window, ctypes.byref(owner))
    user.GetWindowTextW(window, title, len(title))
    filename = next((name for name in names if title.value.startswith(name)), None)
    # Keyboard input is global. Never take focus or type into another process.
    ctrl, key_p, key_up = 0x11, 0x50, 0x02
    if (
        owner.value != pid or not filename
        or any(user.GetAsyncKeyState(key) & 0x8000 for key in (0x10, ctrl, 0x12, key_p))
        or user.GetForegroundWindow() != window.value
    ):
        print("::warning::Skipped Ctrl+P smoke test. No idle foreground probe window.")
        return
    for key, flags in [(ctrl, 0), (key_p, 0), (key_p, key_up), (ctrl, key_up)]:
        user.keybd_event(key, 0, flags, 0)

    def preview(state):
        labels = state["actualWindowLabels"]
        viewers = [label for label in labels if label.startswith("print-")]
        if not viewers:
            return False
        if len(labels) != 3 or len(viewers) != 1:
            raise RuntimeError("Ctrl+P did not create exactly one PDF preview")
        label = viewers[0]
        return (label in state["visibleWindowLabels"]
                and state["windowTitles"].get(label, "").endswith(" · " + filename))

    wait_for("one PDF preview owned by the focused document", preview, expected_pid=pid)
    print("::notice title=WebView2 Ctrl+P::Opened the focused PDF's preview. No print job submitted.")


def run(app):
    app = pathlib.Path(app).resolve()
    mac = sys.platform == "darwin"
    if mac:
        if not app.is_dir() or app.suffix != ".app":
            raise RuntimeError("Expected the separately built probe .app bundle")
        help_result = subprocess.run(["open", "-h"], capture_output=True, text=True)
        help_text = help_result.stdout + help_result.stderr
        for option in ["--env", "--stdout", "--stderr"]:
            if option not in help_text:
                raise RuntimeError(f"Installed macOS open command does not support {option}")
    elif sys.platform not in ("win32", "linux") or not app.is_file():
        raise RuntimeError("Expected the separately built Windows or Linux probe executable")
    fixture = pathlib.Path("artifacts/fixture.pdf").resolve()
    if not fixture.is_file():
        raise RuntimeError("Generate synthetic fixtures with node scripts/fixtures.mjs first")
    pids = set()
    with tempfile.TemporaryDirectory(prefix="pdf-desktop-windows-") as temporary:
        directory = pathlib.Path(temporary)
        first = directory / "Plan A 50%.pdf"
        second = directory / "Weiteres Verzeichnis" / "Plan Süd #2.pdf"
        second.parent.mkdir()
        shutil.copyfile(fixture, first)
        one_page_pdf(second)
        report = directory / "window-state.json"
        stdout = directory / "application.stdout.log"
        stderr = directory / "application.stderr.log"
        latest = None
        primary = None

        def wait_for(description, predicate, expected_pid=None):
            nonlocal latest
            deadline = time.monotonic() + 45
            while time.monotonic() < deadline:
                try:
                    value = read_report(report)
                    if value.get("schemaVersion") != 1:
                        raise RuntimeError("Unexpected native window report schema")
                    pid = value.get("pid")
                    if not isinstance(pid, int) or pid <= 1:
                        raise RuntimeError("Window report lacks a valid application PID")
                    pids.add(pid)
                    latest = value
                    if expected_pid is not None and pid != expected_pid:
                        raise RuntimeError("Warm PDF delivery launched a second application process")
                    if predicate(value):
                        return value
                except (FileNotFoundError, json.JSONDecodeError):
                    pass
                if primary and primary.poll() is not None:
                    break
                time.sleep(0.15)
            logs = "\n".join(
                path.read_text(errors="replace")[-5000:]
                for path in [stdout, stderr]
                if path.exists()
            )
            state = json.dumps(latest, ensure_ascii=False)[:6000]
            raise RuntimeError(f"Failed to observe {description}. Native state: {state}\n{logs}")

        def ready(value, name, page_count):
            actual = value.get("actualWindowLabels", [])
            visible = value.get("visibleWindowLabels", [])
            titles = value.get("windowTitles", {})
            # macOS filesystem/LaunchServices can return decomposed Unicode
            # (e.g. u + combining diaeresis) for a name created as precomposed
            # ü. Compare canonically equivalent text while still requiring the
            # exact filename, page count, visible native window and own title.
            expected_name = unicodedata.normalize("NFC", name)
            return [
                window
                for window in value.get("windows", [])
                if unicodedata.normalize("NFC", window.get("fileName", "")) == expected_name
                and window.get("hasDocument") is True
                and window.get("pageCount") == page_count
                and window.get("busy") is False
                and window.get("label") in actual
                and window.get("label") in visible
                and expected_name in unicodedata.normalize("NFC", titles.get(window.get("label"), ""))
            ]

        try:
            if mac:
                command(
                    "open", "-n", "--env", f"PDF_EDITOR_WINDOW_TEST_REPORT={report}",
                    "--stdout", str(stdout), "--stderr", str(stderr),
                    "-a", str(app), str(first),
                )
            else:
                env = os.environ | {"PDF_EDITOR_WINDOW_TEST_REPORT": str(report)}
                with stdout.open("wb") as out, stderr.open("wb") as err:
                    primary = subprocess.Popen(
                        [str(app), first.name], cwd=first.parent, env=env, stdout=out, stderr=err,
                    )
            cold = wait_for(
                "the cold-start PDF in one actual visible window",
                lambda state: len(state.get("actualWindowLabels", [])) == 1
                and len(ready(state, first.name, 3)) == 1,
            )
            pid = cold["pid"]
            if primary and pid != primary.pid:
                raise RuntimeError("The first PDF was not opened by the launched application process")
            first_label = ready(cold, first.name, 3)[0]["label"]
            if mac:
                command("open", "-a", str(app), str(second))
            else:
                # The installer uses argv. A different cwd also verifies that
                # the single-instance handoff resolves the caller's filename.
                command(str(app), second.name, cwd=second.parent, env=env)
            warm = wait_for(
                "two independent visible PDFs in the existing process",
                lambda state: len(state.get("actualWindowLabels", [])) == 2
                and len(ready(state, first.name, 3)) == 1
                and len(ready(state, second.name, 1)) == 1,
                expected_pid=pid,
            )
            first_window = ready(warm, first.name, 3)[0]
            second_window = ready(warm, second.name, 1)[0]
            if first_window["label"] != first_label or first_label == second_window["label"]:
                raise RuntimeError("The second PDF replaced or reused the first document window")
            if mac:
                resize_report = report.with_suffix(".resize.json")
                deadline = time.monotonic() + 40
                while not resize_report.exists() and time.monotonic() < deadline:
                    time.sleep(0.1)
                outcome = read_report(resize_report)
                if "error" in outcome:
                    raise RuntimeError(outcome["error"])
                print("::notice title=WKWebView PDF resize::" + json.dumps(outcome))
            editor_report = report.with_suffix(".editor.json")
            deadline = time.monotonic() + 60
            while not editor_report.exists() and time.monotonic() < deadline:
                time.sleep(0.1)
            editor = read_report(editor_report)
            if editor.get("passed") is not True:
                raise RuntimeError(editor.get("error", "Missing editor probe result"))
            print("::notice title=Native annotation clipboard::Copied one note, cut a mixed group back and verified independent undo in two desktop windows.")
            print("::notice title=Desktop PDF drop::Synthetic file drops in two native WebViews verified both insertion positions, page counts and undo.")
            if sys.platform == "win32":
                windows_print_shortcut(pid, (first.name, second.name), wait_for)
            delivery = "LaunchServices" if mac else "single-instance argv handoff"
            print(
                "::notice title=Desktop PDF document windows::"
                f"Cold/warm {delivery} opened synthetic 3-page and 1-page PDFs "
                "in two visible native windows of one process. Each MuPDF importer "
                "reported its own filename/page count, and the first window remained intact."
            )
        finally:
            if mac:
                pids.update(owned_processes(app))
                cleanup_processes(app, pids)
            elif primary and primary.poll() is None:
                primary.terminate()
                try:
                    primary.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    primary.kill()
                    primary.wait(timeout=5)


if __name__ == "__main__":
    try:
        if len(sys.argv) != 2:
            raise RuntimeError("Usage: test-desktop-windows.py path/to/probe[.app|.exe]")
        run(sys.argv[1])
    except Exception as error:
        print("::error title=Desktop PDF document windows::" + escaped(error), file=sys.stderr)
        raise SystemExit(1)
