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

logger = logging.getLogger(__name__)

_FONT_SUFFIXES = frozenset({".ttf", ".otf", ".ttc", ".otc"})
_COLLECTION_SUFFIXES = frozenset({".ttc", ".otc"})
# name table IDs: 1 = family, 4 = full name, 16 = typographic family
_NAME_IDS = frozenset({1, 4, 16})
_REGULAR_WEIGHT = 400
_BOLD_WEIGHT = 700


@dataclass(frozen=True)
class FontFace:
    names: frozenset[str]
    weight: int
    italic: bool
    cell_height_ratio: float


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


def _face_from_font(font: TTFont) -> FontFace:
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
    return FontFace(frozenset(names), weight, italic, _cell_height_ratio(font))


def _read_faces(path: Path) -> list[FontFace]:
    fonts: list[TTFont] = []
    try:
        if path.suffix.lower() in _COLLECTION_SUFFIXES:
            fonts = list(TTCollection(str(path), lazy=True).fonts)
        else:
            fonts = [TTFont(str(path), lazy=True)]
        return [_face_from_font(font) for font in fonts]
    except Exception:  # noqa: BLE001 - fontTools raises many types on malformed third-party files
        logger.debug("Skipping unreadable font file %s", path, exc_info=True)
        return []
    finally:
        # lazy=True keeps the file open; on Windows that would lock the file (and its directory).
        for font in fonts:
            font.close()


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


def cell_height_ratio(family: str, *, bold: bool, font_dirs: Iterable[Path] = ()) -> float | None:
    """(winAscent + winDescent) / unitsPerEm of the face libass is expected to use.

    ``font_dirs`` are searched before the system font directories, mirroring the
    ``fontsdir`` option passed to ffmpeg. Returns ``None`` when no face matches.
    """
    wanted = family.strip().lower()
    candidates = [face for face in _all_faces(tuple(Path(d) for d in font_dirs)) if wanted in face.names]
    if not candidates:
        return None
    target_weight = _BOLD_WEIGHT if bold else _REGULAR_WEIGHT
    # min() keeps the first of equal keys, so earlier directories win ties.
    return min(candidates, key=lambda face: (abs(face.weight - target_weight), face.italic)).cell_height_ratio


@lru_cache(maxsize=128)
def _warn_missing_font(family: str) -> None:
    logger.warning(
        "Font %r was not found in the packaged or system font directories; caption size cannot be "
        "calibrated to the preview and libass will substitute another font.",
        family,
    )


def libass_font_size(css_px: float, family: str, *, bold: bool, font_dirs: Iterable[Path] = ()) -> float:
    """Convert a CSS ``font-size`` (em-size, px) to the ASS ``\\fs`` value that draws the same glyphs."""
    ratio = cell_height_ratio(family, bold=bold, font_dirs=font_dirs)
    if ratio is None:
        _warn_missing_font(family)
        return css_px
    return css_px * ratio