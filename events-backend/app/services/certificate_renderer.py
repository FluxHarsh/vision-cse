import io
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import pypdfium2 as pdfium

# Common system font candidates (Windows + Linux) so rendering stays crisp across platforms
FONT_CANDIDATES: dict[str, list[str]] = {
    "sans": [
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\calibri.ttf",
        r"C:\Windows\Fonts\segoeui.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ],
    "bold": [
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\calibrib.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ],
    "serif": [
        r"C:\Windows\Fonts\georgiab.ttf",
        r"C:\Windows\Fonts\georgia.ttf",
        r"C:\Windows\Fonts\timesbd.ttf",
        r"C:\Windows\Fonts\times.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
    ],
}


def _load_font(style: str, size_px: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    size_px = max(12, int(size_px))
    for path in FONT_CANDIDATES.get(style, FONT_CANDIDATES["serif"]):
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size_px)
            except OSError:
                continue
    try:
        return ImageFont.load_default(size=size_px)
    except TypeError:
        return ImageFont.load_default()


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    s = hex_color.lstrip("#")
    if len(s) != 6:
        return (15, 23, 42)
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))


def render_template_to_png_bytes(raw_bytes: bytes, ext: str) -> tuple[bytes, int, int]:
    """Convert uploaded Canva PNG/JPG/WEBP or PDF (page 1) into a normalized RGB PNG."""
    if ext == ".pdf":
        pdf = pdfium.PdfDocument(raw_bytes)
        if len(pdf) < 1:
            raise ValueError("Uploaded PDF has no pages.")
        page = pdf[0]
        # Target ~2000px width for crisp preview & PDF generation without huge memory usage
        width_pt, _height_pt = page.get_size()
        scale = max(1.5, min(3.5, 2000.0 / max(1.0, float(width_pt))))
        bitmap = page.render(scale=scale)
        img = bitmap.to_pil().convert("RGB")
        page.close()
        pdf.close()
    else:
        img = Image.open(io.BytesIO(raw_bytes))
        if img.mode in ("RGBA", "LA", "P"):
            bg = Image.new("RGB", img.size, (255, 255, 255))
            rgba = img.convert("RGBA")
            bg.paste(rgba, mask=rgba.split()[3])
            img = bg
        else:
            img = img.convert("RGB")

    # Cap gigantic images at 2800px max dimension for fast bulk generation
    max_dim = 2800
    if max(img.size) > max_dim:
        img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

    out = io.BytesIO()
    img.save(out, format="PNG", optimize=True)
    return out.getvalue(), img.width, img.height


def render_certificate_pdf(
    template_png_path: Path,
    participant_name: str,
    layout: dict,
    out_pdf_path: Path,
) -> None:
    """Stamp ONLY the participant's name onto the Canva template and save as a crisp PDF."""
    img = Image.open(template_png_path).convert("RGB")
    draw = ImageDraw.Draw(img)

    w, h = img.size
    x_pct = float(layout.get("x_pct", 50.0))
    y_pct = float(layout.get("y_pct", 52.0))
    font_size_pct = float(layout.get("font_size_pct", 4.5))
    font_color = str(layout.get("font_color", "#0f172a"))
    font_style = str(layout.get("font_style", "serif"))
    align = str(layout.get("align", "center"))
    max_width_pct = float(layout.get("max_width_pct", 78.0))

    name = participant_name.strip()
    max_w_px = max(60, int(w * (max_width_pct / 100.0)))
    font_px = max(14, int(w * (font_size_pct / 100.0)))
    font = _load_font(font_style, font_px)

    # Auto-shrink font for very long names so text never overflows the template
    while font_px > 16:
        bbox = draw.textbbox((0, 0), name, font=font)
        text_w = bbox[2] - bbox[0]
        if text_w <= max_w_px:
            break
        font_px = max(16, int(font_px * 0.92))
        font = _load_font(font_style, font_px)

    x_px = int(w * (x_pct / 100.0))
    y_px = int(h * (y_pct / 100.0))
    anchor = "mm" if align == "center" else "lm"

    draw.text((x_px, y_px), name, fill=_hex_to_rgb(font_color), font=font, anchor=anchor)

    out_pdf_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_pdf_path, "PDF", resolution=150.0)
