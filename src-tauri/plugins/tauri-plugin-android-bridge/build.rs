const COMMANDS: &[&str] = &[
    "read_clipboard_image",
    "write_clipboard_text",
    "begin_pdf_save",
    "append_pdf_save",
    "finish_pdf_save",
    "print_pdf",
    "abort_pdf_save",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
