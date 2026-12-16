fn main() {
    tauri_plugin::Builder::new(&[
        "next_pdf_open",
        "read_pdf_open",
        "finish_pdf_open",
        "pick_pdf_open",
        "begin_annotation_copy",
        "append_annotation_copy",
        "abort_annotation_copy",
        "annotation_copy_info",
        "read_annotation_copy",
        "new_pdf_window",
        "report_window_state",
        "close_pdf_window",
        "cancel_window_close",
    ])
    .build();
}
