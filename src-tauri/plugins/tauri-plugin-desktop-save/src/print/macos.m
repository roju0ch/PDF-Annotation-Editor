#import <AppKit/AppKit.h>
#import <PDFKit/PDFKit.h>

int present_pdf_print(const char *path, const char *name) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithFileSystemRepresentation:path isDirectory:NO relativeToURL:nil];
        PDFDocument *pdf = [[PDFDocument alloc] initWithURL:url];
        if (!pdf || !pdf.allowsPrinting) return -1;
        NSPrintInfo *info = [NSPrintInfo.sharedPrintInfo copy];
        NSPrintOperation *operation = [pdf printOperationForPrintInfo:info
            scalingMode:kPDFPrintPageScaleNone autoRotate:YES];
        if (!operation) return -1;
        operation.jobTitle = [NSString stringWithUTF8String:name];
        operation.showsPrintPanel = YES;
        operation.printPanel.options |= NSPrintPanelShowsPaperSize | NSPrintPanelShowsScaling |
            NSPrintPanelShowsOrientation | NSPrintPanelShowsPageRange | NSPrintPanelShowsPreview;
        BOOL success = [operation runOperation];
        if ([operation.printInfo.jobDisposition isEqualToString:NSPrintCancelJob]) return 0;
        return success ? 1 : -1;
    }
}
