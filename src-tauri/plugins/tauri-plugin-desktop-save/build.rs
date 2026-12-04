fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        cc::Build::new()
            .file("src/print/macos.m")
            .flag("-fobjc-arc")
            .compile("pdf_print");
        println!("cargo:rerun-if-changed=src/print/macos.m");
        println!("cargo:rustc-link-lib=framework=PDFKit");
        println!("cargo:rustc-link-lib=framework=AppKit");
    }
    tauri_plugin::Builder::new(&[
        "begin_pdf_save",
        "append_pdf_save",
        "finish_pdf_save",
        "print_pdf",
        "abort_pdf_save",
    ])
    .build();
}
