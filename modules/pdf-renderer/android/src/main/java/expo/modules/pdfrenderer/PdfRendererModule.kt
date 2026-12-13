package expo.modules.pdfrenderer

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.UUID

class PdfRendererModule : Module() {
  private fun openPdfDescriptor(fileUri: String): ParcelFileDescriptor {
    val context = appContext.reactContext
      ?: throw CodedException("ERR_PDF_RENDER", "React context is unavailable.", null)

    return if (fileUri.startsWith("content://")) {
      context.contentResolver.openFileDescriptor(Uri.parse(fileUri), "r")
        ?: throw CodedException("ERR_PDF_CORRUPT", "Unable to open PDF content URI.", null)
    } else {
      val cleanPath = if (fileUri.startsWith("file://")) {
        Uri.parse(fileUri).path ?: fileUri.removePrefix("file://")
      } else {
        fileUri
      }
      val file = File(cleanPath)
      if (!file.exists()) {
        throw CodedException("ERR_PDF_CORRUPT", "PDF file does not exist.", null)
      }
      ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("PdfRenderer")

    AsyncFunction("getPageCount") { fileUri: String ->
      var pfd: ParcelFileDescriptor? = null
      var renderer: PdfRenderer? = null
      try {
        pfd = openPdfDescriptor(fileUri)
        renderer = PdfRenderer(pfd)
        renderer.pageCount
      } catch (e: SecurityException) {
        throw CodedException("ERR_PDF_PASSWORD", "PDF is password protected.", e)
      } catch (e: IOException) {
        throw CodedException("ERR_PDF_CORRUPT", "PDF is corrupted or unreadable.", e)
      } catch (e: CodedException) {
        throw e
      } catch (e: Exception) {
        throw CodedException("ERR_PDF_RENDER", e.localizedMessage ?: "Failed to read PDF.", e)
      } finally {
        try {
          renderer?.close()
        } catch (_: Exception) {}
        try {
          pfd?.close()
        } catch (_: Exception) {}
      }
    }

    AsyncFunction("renderPageToImage") { fileUri: String, pageIndex: Int, targetLongSidePx: Int ->
      val context = appContext.reactContext
        ?: throw CodedException("ERR_PDF_RENDER", "React context is unavailable.", null)

      var pfd: ParcelFileDescriptor? = null
      var renderer: PdfRenderer? = null
      var page: PdfRenderer.Page? = null
      var bitmap: Bitmap? = null

      try {
        pfd = openPdfDescriptor(fileUri)
        renderer = PdfRenderer(pfd)

        if (pageIndex < 0 || pageIndex >= renderer.pageCount) {
          throw CodedException("ERR_PDF_RENDER", "PDF page index out of bounds.", null)
        }

        page = renderer.openPage(pageIndex)
        val pageWidth = page.width.coerceAtLeast(1)
        val pageHeight = page.height.coerceAtLeast(1)
        val longSide = maxOf(pageWidth, pageHeight)
        val clampedTarget = targetLongSidePx.coerceIn(600, 2600)
        val scale = (clampedTarget.toDouble() / longSide.toDouble()).coerceIn(0.5, 6.0)

        val outWidth = (pageWidth * scale).toInt().coerceIn(1, 2800)
        val outHeight = (pageHeight * scale).toInt().coerceIn(1, 2800)

        val bmp = Bitmap.createBitmap(outWidth, outHeight, Bitmap.Config.ARGB_8888)
        bitmap = bmp
        val canvas = Canvas(bmp)
        canvas.drawColor(Color.WHITE)

        page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT)

        val outputFile = File(context.cacheDir, "pdf_ocr_${UUID.randomUUID()}.jpg")
        FileOutputStream(outputFile).use { out ->
          bmp.compress(Bitmap.CompressFormat.JPEG, 90, out)
          out.flush()
        }

        mapOf(
          "uri" to Uri.fromFile(outputFile).toString(),
          "width" to outWidth,
          "height" to outHeight
        )
      } catch (e: SecurityException) {
        throw CodedException("ERR_PDF_PASSWORD", "PDF is password protected.", e)
      } catch (e: IOException) {
        throw CodedException("ERR_PDF_CORRUPT", "PDF is corrupted or unreadable.", e)
      } catch (e: OutOfMemoryError) {
        throw CodedException("ERR_PDF_RENDER", "Out of memory rendering PDF page.", e)
      } catch (e: CodedException) {
        throw e
      } catch (e: Exception) {
        throw CodedException("ERR_PDF_RENDER", e.localizedMessage ?: "Failed to render PDF page.", e)
      } finally {
        try {
          bitmap?.recycle()
        } catch (_: Exception) {}
        try {
          page?.close()
        } catch (_: Exception) {}
        try {
          renderer?.close()
        } catch (_: Exception) {}
        try {
          pfd?.close()
        } catch (_: Exception) {}
      }
    }
  }
}
