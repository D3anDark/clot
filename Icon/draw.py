"""Draws the Clot icon: python3 Icon/draw.py OUT_DIR [TOP BOTTOM]

Writes the layers of Icon/AppIcon.icon and, in OUT_DIR, clot.svg plus a PNG for each hicolor size.
Needs ImageMagick with librsvg."""
import pathlib, subprocess, sys

A, H, CX, CY = 100, 95, 512, 366
HEAD = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">'


def iso(x, y, z):
    return f"{CX + (x - y) * A:g} {CY + (x + y) * A / 2 - z * H:g}"


def shape(points, color):
    return f'<path fill="{color}" d="M{"L".join(iso(*p) for p in points)}z"/>'


def rock(r, top, bottom):
    left = [(-r, r, top), (r, r, top), (r, r, bottom), (-r, r, bottom)]
    right = [(r, r, top), (r, -r, top), (r, -r, bottom), (r, r, bottom)]
    return shape(left, "#c3ccd8") + shape(right, "#7d889a")


def runs(depths, at):
    """The lower edge of the clot on one side: equal columns, each as deep as its number."""
    step = 4 / len(depths)
    return [at(-2 + step * (i + e), -d) for i, d in enumerate(depths) for e in (0, 1)]


rocks = rock(0.7, -3.2, -4.5) + rock(1.35, -2.0, -3.4) + rock(2, 0, -2.2)
clot = (
    shape([(2, 2, 0), (-2, 2, 0)] + runs((1.0, 0.5, 1.8, 0.8), lambda t, z: (t, 2, z)), "#dc1f3a")
    + shape([(2, -2, 0), (2, 2, 0)] + runs((0.5, 1.5, 0.5, 1.1), lambda t, z: (2, -t, z)), "#8b0f22")
    + shape([(-2, -2, 0), (2, -2, 0), (2, 2, 0), (-2, 2, 0)], "#ff6b78")
)

if __name__ == "__main__":
    out = pathlib.Path(sys.argv[1])
    top, bottom = sys.argv[2:4] if len(sys.argv) > 3 else ("#2a3038", "#0f1216")
    assets = pathlib.Path(__file__).parent / "AppIcon.icon/Assets"
    (assets / "rock.svg").write_text(f"{HEAD}{rocks}</svg>\n")
    (assets / "clot.svg").write_text(f"{HEAD}{clot}</svg>\n")
    tile = (
        '<defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">'
        f'<stop stop-color="{top}"/><stop offset="1" stop-color="{bottom}"/></linearGradient></defs>'
        '<rect width="1024" height="1024" rx="230" fill="url(#fill)"/>'
    )
    out.mkdir(parents=True, exist_ok=True)
    (out / "clot.svg").write_text(f"{HEAD}{tile}{rocks}{clot}</svg>\n")
    for size in (16, 24, 32, 48, 64, 128, 256, 512):
        png = out / f"clot-{size}.png"
        subprocess.run(["magick", "-background", "none", out / "clot.svg", "-resize", f"{size}x{size}", "-strip", png], check=True)
