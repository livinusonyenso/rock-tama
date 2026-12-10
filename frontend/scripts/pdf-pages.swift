// macOS PDFKit helper for scripts/prepare-certificates.mjs (no npm dependency).
//   swift scripts/pdf-pages.swift render <input.pdf> <outputPrefix> <dpi>
//     Writes <outputPrefix>-<n>.png (1-based), one line per page: "<path> <width>x<height>".
//   swift scripts/pdf-pages.swift assemble <output.pdf> <dpi> <page1.jpg> [page2.jpg ...]
//     Builds an image-only PDF: each JPEG becomes one page sized at <dpi>. No text layer is carried over,
//     so anything painted over in the images cannot be recovered from the output.
import AppKit
import PDFKit

func fail(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

let args = CommandLine.arguments
guard args.count >= 2 else { fail("usage: pdf-pages.swift render|assemble ...") }

switch args[1] {
case "render":
  guard args.count == 5, let doc = PDFDocument(url: URL(fileURLWithPath: args[2])), let dpi = Double(args[4]) else {
    fail("usage: pdf-pages.swift render <input.pdf> <outputPrefix> <dpi>")
  }
  let scale = dpi / 72.0
  for index in 0..<doc.pageCount {
    guard let page = doc.page(at: index) else { continue }
    let box = page.bounds(for: .mediaBox)
    let rotated = page.rotation % 180 != 0
    let width = Int((rotated ? box.height : box.width) * scale), height = Int((rotated ? box.width : box.height) * scale)
    guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
          let context = NSGraphicsContext(bitmapImageRep: rep) else { fail("cannot create bitmap") }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    let cg = context.cgContext
    cg.setFillColor(NSColor.white.cgColor)
    cg.fill(CGRect(x: 0, y: 0, width: width, height: height))
    cg.scaleBy(x: CGFloat(scale), y: CGFloat(scale))
    page.draw(with: .mediaBox, to: cg)
    NSGraphicsContext.restoreGraphicsState()
    let out = "\(args[3])-\(index + 1).png"
    guard let png = rep.representation(using: .png, properties: [:]) else { fail("cannot encode \(out)") }
    try! png.write(to: URL(fileURLWithPath: out))
    print("\(out) \(width)x\(height)")
  }

case "assemble":
  guard args.count >= 5, let dpi = Double(args[3]) else { fail("usage: pdf-pages.swift assemble <output.pdf> <dpi> <page.jpg>...") }
  let data = NSMutableData()
  guard let consumer = CGDataConsumer(data: data as CFMutableData),
        let pdf = CGContext(consumer: consumer, mediaBox: nil, nil) else { fail("cannot create PDF context") }
  for path in args[4...] {
    guard let provider = CGDataProvider(filename: path),
          let image = CGImage(jpegDataProviderSource: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { fail("cannot read \(path)") }
    var box = CGRect(x: 0, y: 0, width: Double(image.width) * 72 / dpi, height: Double(image.height) * 72 / dpi)
    pdf.beginPage(mediaBox: &box)
    pdf.draw(image, in: box)
    pdf.endPage()
  }
  pdf.closePDF()
  try! (data as Data).write(to: URL(fileURLWithPath: args[2]))
  print("\(args[2]) \(args.count - 4) pages")

default:
  fail("unknown mode \(args[1])")
}
