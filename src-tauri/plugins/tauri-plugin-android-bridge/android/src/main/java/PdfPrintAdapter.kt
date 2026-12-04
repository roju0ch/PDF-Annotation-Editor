package io.github.roju0ch.pdfannotationeditor.androidbridge

import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import java.io.FileInputStream
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

data class PdfPrintSource(val name: String, val input: FileInputStream)

/** A fixed-layout PDF, following Android's PrintFileDocumentAdapter contract. */
class PdfPrintAdapter(private val source: PdfPrintSource, pageCount: Int) : PrintDocumentAdapter() {
    private val writer = Executors.newSingleThreadExecutor()
    private val info = PrintDocumentInfo.Builder(source.name)
        .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
        .setPageCount(pageCount)
        .build()

    override fun onLayout(oldAttributes: PrintAttributes?, newAttributes: PrintAttributes,
                          cancellation: CancellationSignal, callback: LayoutResultCallback, extras: Bundle?) {
        if (cancellation.isCanceled) callback.onLayoutCancelled()
        else callback.onLayoutFinished(info, false)
    }

    override fun onWrite(pages: Array<out PageRange>, destination: ParcelFileDescriptor,
                         cancellation: CancellationSignal, callback: WriteResultCallback) {
        try {
            writer.execute {
                try {
                    ParcelFileDescriptor.AutoCloseOutputStream(destination).use { output ->
                        source.input.channel.position(0)
                        val buffer = ByteArray(64 * 1024)
                        while (!cancellation.isCanceled) {
                            val count = source.input.read(buffer)
                            if (count < 0) break
                            output.write(buffer, 0, count)
                        }
                    }
                    // The spooler applies selected ranges to the full PDF delivered here.
                    if (cancellation.isCanceled) callback.onWriteCancelled()
                    else callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
                } catch (_: Exception) {
                    if (cancellation.isCanceled) callback.onWriteCancelled()
                    else callback.onWriteFailed("Die PDF konnte nicht an den Druckdienst übergeben werden.")
                }
            }
        } catch (_: RejectedExecutionException) {
            destination.close()
            callback.onWriteCancelled()
        }
    }

    override fun onFinish() {
        writer.shutdownNow()
        source.input.close()
        super.onFinish()
    }
}
