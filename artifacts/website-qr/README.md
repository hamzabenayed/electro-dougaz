# Electro Dougaz website QR code

Destination: **https://electro-dougaz.tn**

- `electro-dougaz-qr.svg`: scalable vector for the print shop or a poster layout.
- `electro-dougaz-qr.png`: high-resolution version for sharing and document editors.
- Black modules on an opaque white background, with a four-module quiet zone and
  high error correction. No tracking service or third-party redirect is involved.

Keep the complete white border. Do not stretch, crop, recolor to low contrast, or
place a logo/text over the code. Start with at least 4 cm square for close-range
shop signage; increase its size for posters read from farther away. Test a physical
proof with several phones before bulk printing. Print the readable website address
near the code so visitors can also type it.

The QR code itself has no expiry date; the domain and website must remain active.
The encoded address cannot be changed in already printed copies, but the website
behind that same address can be updated normally.

## Reproduce and verify

Use a separate Python environment, not the website's application dependencies:

```sh
python -m pip install 'qrcode[pil]==8.2' 'zxing-cpp==2.3.0'
python artifacts/website-qr/generate.py
```

The script independently decodes the PNG with ZXing at full and reduced resolution
and fails unless both contain the exact HTTPS destination. The SVG is generated
from the same QR matrix.
