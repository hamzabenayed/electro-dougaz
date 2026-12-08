"""Generate and independently decode the shop's static, print-friendly QR code.

Run with qrcode[pil]==8.2 and zxing-cpp==2.3.0 in an isolated environment.
No website credentials, tracking links, or network requests are used.
"""

from pathlib import Path

import qrcode
import qrcode.image.svg
from PIL import Image
import zxingcpp


URL = "https://electro-dougaz.tn"
OUTPUT = Path(__file__).resolve().parent


def main():
    qr = qrcode.QRCode(
        error_correction=qrcode.constants.ERROR_CORRECT_H,
        box_size=48,
        border=4,
    )
    qr.add_data(URL)
    qr.make(fit=True)

    png = OUTPUT / "electro-dougaz-qr.png"
    svg = OUTPUT / "electro-dougaz-qr.svg"
    qr.make_image(fill_color="black", back_color="white").save(png)
    # Explicit white background keeps the quiet zone intact on colored paper layouts.
    qr.make_image(image_factory=qrcode.image.svg.SvgPathFillImage).save(svg)

    with Image.open(png) as image:
        result = zxingcpp.read_barcode(image)
        assert result is not None and result.text == URL, "QR destination verification failed"
        assert image.width == image.height
        # Also test a smaller rendition, representative of ordinary print/export sizes.
        reduced = image.convert("RGB").resize((320, 320), Image.Resampling.LANCZOS)
        small_result = zxingcpp.read_barcode(reduced)
        assert small_result is not None and small_result.text == URL
        print(f"Verified QR destination: {result.text}")
        print(f"PNG: {image.width} x {image.height} pixels; SVG: scalable vector")


if __name__ == "__main__":
    main()
