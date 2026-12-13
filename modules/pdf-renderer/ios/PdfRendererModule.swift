import ExpoModulesCore
import PDFKit
import UIKit

public class PdfRendererModule: Module {
  private func resolveUrl(_ fileUri: String) -> URL? {
    if fileUri.hasPrefix("file://") {
      return URL(string: fileUri)
    }
    return URL(fileURLWithPath: fileUri)
  }

  public func definition() -> ModuleDefinition {
    Name("PdfRenderer")

    AsyncFunction("getPageCount") { (fileUri: String) -> Int in
      guard let url = resolveUrl(fileUri),
            let pdfDocument = PDFDocument(url: url) else {
        throw Exception(name: "ERR_PDF_CORRUPT", description: "PDF is corrupted or unreadable.")
      }
      if pdfDocument.isEncrypted || pdfDocument.isLocked {
        throw Exception(name: "ERR_PDF_PASSWORD", description: "PDF is password protected.")
      }
      return pdfDocument.pageCount
    }

    AsyncFunction("renderPageToImage") { (fileUri: String, pageIndex: Int, targetLongSidePx: Int) -> [String: Any] in
      guard let url = resolveUrl(fileUri),
            let pdfDocument = PDFDocument(url: url) else {
        throw Exception(name: "ERR_PDF_CORRUPT", description: "PDF is corrupted or unreadable.")
      }
      if pdfDocument.isEncrypted || pdfDocument.isLocked {
        throw Exception(name: "ERR_PDF_PASSWORD", description: "PDF is password protected.")
      }
      guard pageIndex >= 0, pageIndex < pdfDocument.pageCount,
            let pdfPage = pdfDocument.page(at: pageIndex) else {
        throw Exception(name: "ERR_PDF_RENDER", description: "PDF page index out of bounds.")
      }

      let pageRect = pdfPage.bounds(for: .mediaBox)
      let longSide = max(max(pageRect.width, pageRect.height), 1.0)
      let clampedTarget = CGFloat(min(max(targetLongSidePx, 600), 2600))
      let scale = min(max(clampedTarget / longSide, 0.5), 6.0)
      let targetSize = CGSize(
        width: min(max(round(pageRect.width * scale), 1), 2800),
        height: min(max(round(pageRect.height * scale), 1), 2800)
      )

      let format = UIGraphicsImageRendererFormat()
      format.scale = 1.0
      let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)

      let image = renderer.image { ctx in
        UIColor.white.set()
        ctx.fill(CGRect(origin: .zero, size: targetSize))

        ctx.cgContext.translateBy(x: 0.0, y: targetSize.height)
        ctx.cgContext.scaleBy(x: scale, y: -scale)
        ctx.cgContext.translateBy(x: -pageRect.origin.x, y: -pageRect.origin.y)
        pdfPage.draw(with: .mediaBox, to: ctx.cgContext)
      }

      guard let data = image.jpegData(compressionQuality: 0.9) else {
        throw Exception(name: "ERR_PDF_RENDER", description: "Failed to encode PDF page as JPEG.")
      }

      let fileURL = FileManager.default.temporaryDirectory
        .appendingPathComponent("pdf_ocr_\(UUID().uuidString).jpg")
      try data.write(to: fileURL)

      return [
        "uri": fileURL.absoluteString,
        "width": Int(targetSize.width),
        "height": Int(targetSize.height),
      ]
    }
  }
}
