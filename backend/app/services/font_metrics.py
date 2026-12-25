"""Font metric helpers that make ASS (libass) font sizes match CSS font sizes.

The caption editor preview is HTML/CSS, where ``font-size`` is the em-size. libass
(used by ffmpeg's ``ass`` filter) instead treats ``\\fs`` / ``Fontsize`` as the font's
*cell height*: ``usWinAscent + usWinDescent`` from the OS/2 table. Sending the CSS
number straight into ``\\fs`` therefore renders the glyphs ``1 / cell_height_ratio``
times too small, and the ratio is different for every font (about 1.1 for Times New
Roman, about 1.7 for Anton). Multiplying the CSS size by the font's cell-height
ratio makes both renderers draw the same glyph size.
"""

from __future__ import annotations

import logging
import os
import sys
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Iterable

from fontTools.ttLib import TTCollection, TTFont
import uharfbuzz as hb

logger = logging.getLogger(__name__)

_FONT_SUFFIXES = frozenset({".ttf", ".otf", ".ttc", ".otc"})
_COLLECTION_SUFFIXES = frozenset({".ttc", ".otc"})
_MEASUREMENT_FONT_FILES = {
    "Anton": "Anton.ttf",
    "Bebas Neue": "BebasNeue.ttf",
    "Noto Nastaliq Urdu": "NotoNastaliqUrdu.ttf",
}
# name table IDs: 1 = family, 4 = full name, 16 = typographic family
_NAME_IDS = frozenset({1, 4, 16})
# Letters Urdu needs beyond Arabic, plus common shared ones. Several fonts (Rubik, DejaVu Sans)
# contain Arabic but miss some of these, which shows up as empty boxes in the video.
_URDU_REQUIRED_LETTERS = frozenset("ابتجدرسعفلمنوپٹچڈڑژکگںھہئیے")
_REGULAR_WEIGHT = 400
_BOLD_WEIGHT = 700


@dataclass(frozen=True)
class FontFace:
    names: frozenset[str]
    weight: int
    italic: bool
    cell_height_ratio: float
    path: Path


def _system_font_dirs() -> tuple[Path, ...]:
    if sys.platform.startswith("win"):
        windir = Path(os.environ.get("WINDIR", r"C:\Windows"))
        dirs = [windir / "Fonts"]
        local_app_data = os.environ.get("LOCALAPPDATA")
        if local_app_data:
            dirs.append(Path(local_app_data) / "Microsoft" / "Windows" / "Fonts")
        return tuple(dirs)
    if sys.platform == "darwin":
        return (Path("/System/Library/Fonts"), Path("/Library/Fonts"), Path.home() / "Library" / "Fonts")
    return (Path("/usr/share/fonts"), Path("/usr/local/share/fonts"), Path.home() / ".fonts")


def _cell_height_ratio(font: TTFont) -> float:
    units_per_em = font["head"].unitsPerEm
    os2 = font["OS/2"] if "OS/2" in font else None
    if os2 is not None and (os2.usWinAscent + os2.usWinDescent) > 0:
        return (os2.usWinAscent + os2.usWinDescent) / units_per_em
    hhea = font["hhea"]  # only used when the OS/2 table is missing or empty
    return (hhea.ascent - hhea.descent) / units_per_em


def _face_from_font(font: TTFont, path: Path) -> FontFace:
    names: set[str] = set()
    for record in font["name"].names:
        if record.nameID in _NAME_IDS:
            try:
                names.add(record.toUnicode().strip().lower())
            except UnicodeDecodeError:
                continue
    os2 = font["OS/2"] if "OS/2" in font else None
    weight = int(os2.usWeightClass) if os2 is not None else _REGULAR_WEIGHT
    italic = bool(os2.fsSelection & 1) if os2 is not None else bool(font["head"].macStyle & 2)
    return FontFace(frozenset(names), weight, italic, _cell_height_ratio(font), path)


def _read_faces(path: Path) -> list[FontFace]:
    fonts: list[TTFont] = []
    try:
        if path.suffix.lower() in _COLLECTION_SUFFIXES:
            fonts = list(TTCollection(str(path), lazy=True).fonts)
        else:
            fonts = [TTFont(str(path), lazy=True)]
        return [_face_from_font(font, path) for font in fonts]
    except Exception:  # noqa: BLE001 - fontTools raises many types on malformed third-party files
        logger.debug("Skipping unreadable font file %s", path, exc_info=True)
        return []
    finally:
        # lazy=True keeps the file open; on Windows that would lock the file (and its directory).
        for font in fonts:
            font.close()


@lru_cache(maxsize=256)
def _font_face_names(path: Path, modified_ns: int) -> frozenset[str]:
    """Return family/full-name identifiers embedded in a font file."""
    return frozenset(name for face in _read_faces(path) for name in face.names)


def font_face_names(path: Path) -> frozenset[str]:
    return _font_face_names(path, path.stat().st_mtime_ns)


@lru_cache(maxsize=256)
def _faces_in(directory: Path, directory_mtime_ns: int) -> tuple[FontFace, ...]:
    # directory_mtime_ns is only a cache key: uploading a font into the directory invalidates it.
    faces: list[FontFace] = []
    for path in sorted(directory.rglob("*")):
        if path.suffix.lower() in _FONT_SUFFIXES and path.is_file():
            faces.extend(_read_faces(path))
    return tuple(faces)


def _all_faces(font_dirs: Iterable[Path]) -> list[FontFace]:
    faces: list[FontFace] = []
    for directory in (*font_dirs, *_system_font_dirs()):
        if directory.is_dir():
            faces.extend(_faces_in(directory, directory.stat().st_mtime_ns))
    return faces


def resolve_font_face(
    family: str,
    *,
    bold: bool,
    font_dirs: Iterable[Path] = (),
) -> FontFace | None:
    """Resolve the closest face using the same search order as caption font metrics.

    ``font_dirs`` are searched before the system font directories, mirroring the
    ``fontsdir`` option passed to ffmpeg. Returns ``None`` when no face matches.
    """
    wanted = family.strip().lower()
    candidates = [face for face in _all_faces(tuple(Path(d) for d in font_dirs)) if wanted in face.names]
    if not candidates:
        return None
    target_weight = _BOLD_WEIGHT if bold else _REGULAR_WEIGHT
    # min() keeps the first of equal keys, so earlier directories win ties.
    return min(candidates, key=lambda face: (abs(face.weight - target_weight), face.italic))


@lru_cache(maxsize=256)
def _file_supports_urdu(path: Path, modified_ns: int) -> bool:
    try:
        if path.suffix.lower() in _COLLECTION_SUFFIXES:
            font = TTFont(str(path), lazy=True, fontNumber=0)
        else:
            font = TTFont(str(path), lazy=True)
        with font:
            cmap = font.getBestCmap() or {}
    except Exception:  # noqa: BLE001 - fontTools raises many types on malformed third-party files
        logger.warning("Could not read the character map of %s", path, exc_info=True)
        return False
    return all(ord(letter) in cmap for letter in _URDU_REQUIRED_LETTERS)


def supports_urdu(family: str, *, bold: bool, font_dirs: Iterable[Path] = ()) -> bool:
    """Whether the face used for ``family`` contains every letter needed for Urdu."""
    face = resolve_font_face(family, bold=bold, font_dirs=font_dirs)
    if face is None:
        return False
    return _file_supports_urdu(face.path, face.path.stat().st_mtime_ns)


def cell_centre_ratio(family: str, *, bold: bool, font_dirs: Iterable[Path] = ()) -> float:
    """Height of the libass line centre above the baseline, in em.

    libass centres a line on the usWinAscent / usWinDescent cell, browsers may use other
    font metrics. Placing text by its baseline keeps both renderers identical.
    """
    face = resolve_font_face(family, bold=bold, font_dirs=font_dirs)
    if face is None:
        raise FileNotFoundError(f"Required caption font is unavailable: {family}")
    with TTFont(str(face.path), lazy=True, fontNumber=0) as font:
        units_per_em = font["head"].unitsPerEm
        os2 = font["OS/2"] if "OS/2" in font else None
        if os2 is not None and (os2.usWinAscent + os2.usWinDescent) > 0:
            return (os2.usWinAscent - os2.usWinDescent) / 2 / units_per_em
        hhea = font["hhea"]
        return (hhea.ascent + hhea.descent) / 2 / units_per_em


def cell_height_ratio(family: str, *, bold: bool, font_dirs: Iterable[Path] = ()) -> float | None:
    """(winAscent + winDescent) / unitsPerEm of the face libass is expected to use."""
    face = resolve_font_face(family, bold=bold, font_dirs=font_dirs)
    return face.cell_height_ratio if face else None


def libass_font_size(css_px: float, family: str, *, bold: bool, font_dirs: Iterable[Path] = ()) -> float:
    """Convert a CSS ``font-size`` (em-size, px) to the ASS ``\\fs`` value that draws the same glyphs."""
    ratio = cell_height_ratio(family, bold=bold, font_dirs=font_dirs)
    if ratio is None:
        raise FileNotFoundError(f"Required caption font is unavailable: {family}")
    return css_px * ratio


@lru_cache(maxsize=8)
def _measurement_font(font_path: Path) -> tuple[hb.Font, int]:
    face = hb.Face(font_path.read_bytes())
    font = hb.Font(face)
    font.scale = (face.upem, face.upem)
    return font, face.upem


def _shape(
    text: str,
    family: str,
    *,
    direction: str,
    script: str,
    language: str,
    font_dirs: Iterable[Path],
) -> tuple[list, int]:
    """Shape text with the bundled font; returns (glyph info, position) pairs and the em size."""
    filename = _MEASUREMENT_FONT_FILES.get(family)
    if filename is None:
        raise ValueError(f"No shaped text measurement font is configured for {family!r}")

    candidates = [Path(directory) / filename for directory in font_dirs]
    candidates.append(Path(__file__).resolve().parents[2] / "fonts" / filename)
    font_path = next((path for path in candidates if path.is_file()), None)
    if font_path is None:
        raise FileNotFoundError(f"Required caption font is unavailable: {filename}")

    font, units_per_em = _measurement_font(font_path)
    buffer = hb.Buffer()
    buffer.add_str(text)
    buffer.direction = direction
    buffer.script = script
    buffer.language = language
    hb.shape(font, buffer)
    return list(zip(buffer.glyph_infos, buffer.glyph_positions)), units_per_em


def libass_centre_shift_px(
    text: str,
    family: str,
    font_size_px: float,
    *,
    direction: str,
    script: str,
    language: str,
    font_dirs: Iterable[Path] = (),
) -> float:
    """How far libass draws a centred line away from its true centre, in px.

    libass measures each letter from its first glyph. Nastaliq stores dots as separate,
    offset glyphs that come first, so the measured box - and the centred line - shifts.
    Subtract this value from the x position to centre the line like a browser does.
    """
    glyphs, units_per_em = _shape(
        text, family, direction=direction, script=script, language=language, font_dirs=font_dirs
    )
    if not glyphs:
        return 0.0
    first_x: dict[int, float] = {}
    advances: dict[int, float] = {}
    cursor = 0.0
    for info, position in glyphs:
        first_x.setdefault(info.cluster, cursor + position.x_offset)
        advances[info.cluster] = advances.get(info.cluster, 0.0) + position.x_advance
        cursor += position.x_advance
    box_centre = (
        min(first_x.values())
        + max(first_x[cluster] + advances[cluster] for cluster in first_x)
    ) / 2
    return (cursor / 2 - box_centre) * font_size_px / units_per_em


def shaped_text_width_px(
    text: str,
    family: str,
    font_size_px: float,
    *,
    direction: str,
    script: str,
    language: str,
    font_dirs: Iterable[Path] = (),
) -> float:
    """Measure shaped text at CSS-equivalent pixels with the bundled font file."""
    if not text:
        return 0.0
    glyphs, units_per_em = _shape(
        text, family, direction=direction, script=script, language=language, font_dirs=font_dirs
    )
    advance = abs(sum(position.x_advance for _, position in glyphs))
    return advance * font_size_px / units_per_em