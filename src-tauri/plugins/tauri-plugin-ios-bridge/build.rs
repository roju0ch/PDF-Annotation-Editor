fn main() {
    tauri_plugin::Builder::new(&[
        "begin_pdf_save",
        "append_pdf_save",
        "finish_pdf_save",
        "print_pdf",
        "abort_pdf_save",
    ])
    .ios_path("ios")
    .build();
}
