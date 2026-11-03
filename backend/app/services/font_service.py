from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from uuid import UUID, uuid4

from fontTools.ttLib import TTFont, TTLibError

from app.core.config import get_settings


_TTF_SIGNATURE = b"\x00\x01\x00\x00"
_OTF_SIGNATURE = b"OTTO"
_ALLOWED_EXTENSIONS = {".ttf", ".otf"}
_CANONICAL_MIME_TYPES = {
    ".ttf": "font/ttf",
    ".otf": "font/otf",
}
_FILENAME_SEPARATOR = re.compile(r"[^A-Za-z0-9._-]+")


class FontValidationError(ValueError):
    """Raised when an uploaded font cannot be safely used."""


@dataclass(frozen=True)
class ValidatedFont:
    asset_id: UUID
    display_name: str
    family_name: str
    extension: str
    mime_type: str
    file_size: int
    content: bytes

    @property
    def storage_key(self) -> str:
        return f"caption-fonts/{self.asset_id}/{self._storage_filename}"

    @property
    def _storage_filename(self) -> str:
        return f"font{self.extension}"


def sanitize_display_name(filename: str) -> str:
    """Return a safe display-only filename without path components."""
    candidate = Path(filename or "").name
    candidate = unicodedata.normalize("NFKC", candidate)
    candidate = _FILENAME_SEPARATOR.sub("-", candidate).strip(".- ")
    if not candidate:
        raise FontValidationError("A valid font filename is required")
    return candidate[:255]


def _extension(filename: str) -> str:
    extension = Path(filename).suffix.lower()
    if extension not in _ALLOWED_EXTENSIONS:
        raise FontValidationError("Only .ttf and .otf font files are supported")
    return extension


def _validate_signature(content: bytes, extension: str) -> str:
    signature = content[:4]
    if signature == _TTF_SIGNATURE:
        detected_extension = ".ttf"
    elif signature == _OTF_SIGNATURE:
        detected_extension = ".otf"
    else:
        raise FontValidationError("The uploaded file is not a valid TTF or OTF font")

    if detected_extension != extension:
        raise FontValidationError(
            f"The .{extension.lstrip('.')} filename does not match the font format"
        )
    return detected_extension


def _canonical_mime_type(extension: str) -> str:
    try:
        return _CANONICAL_MIME_TYPES[extension]
    except KeyError as exc:
        raise FontValidationError("Only .ttf and .otf font files are supported") from exc


def _font_family(font: TTFont) -> str:
    if "name" not in font:
        raise FontValidationError("The font does not contain a family name")

    names = font["name"].names
    preferred: list[str] = []
    for record in names:
        if record.nameID not in {1, 16}:
            continue
        try:
            value = record.toUnicode().strip()
        except (UnicodeDecodeError, ValueError):
            continue
        if value and value not in preferred:
            preferred.append(value)
    if not preferred:
        raise FontValidationError("The font does not contain a family name")
    return preferred[0][:255]


def _parse_font(content: bytes) -> str:
    try:
        font = TTFont(
            BytesIO(content),
            lazy=False,
            recalcBBoxes=False,
            recalcTimestamp=False,
        )
        try:
            return _font_family(font)
        finally:
            font.close()
    except (TTLibError, OSError, ValueError, UnicodeError) as exc:
        raise FontValidationError("The uploaded font is malformed or corrupted") from exc


def validate_font(
    filename: str,
    content: bytes,
    content_type: str | None = None,
    *,
    asset_id: UUID | None = None,
    max_size: int | None = None,
) -> ValidatedFont:
    """Validate an uploaded font and extract its trusted family metadata."""
    if not isinstance(content, bytes) or not content:
        raise FontValidationError("The uploaded font is empty")

    extension = _extension(filename)
    limit = max_size if max_size is not None else get_settings().custom_font_max_file_size_bytes
    if limit <= 0:
        raise FontValidationError("Custom font upload is not configured correctly")
    if len(content) > limit:
        raise FontValidationError("The font exceeds the maximum allowed size")

    _validate_signature(content, extension)
    family_name = _parse_font(content)

    return ValidatedFont(
        asset_id=asset_id or uuid4(),
        display_name=sanitize_display_name(filename),
        family_name=family_name,
        extension=extension,
        mime_type=_canonical_mime_type(extension),
        file_size=len(content),
        content=content,
    )
