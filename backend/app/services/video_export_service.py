from __future__ import annotations

import math
import re
import subprocess
from pathlib import Path
from typing import Iterable

from app.schemas.video import CaptionExportStyle, ExportCaptionSegment, ExportCaptionWord

_HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
_SAFE_FONT_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,127}$")
_FONT_NAMES = {
    "sans-serif": "Arial",
    "serif": "Times New Roman",
    "monospace": "Courier New",
    "'Courier New', Courier, monospace": "Courier New",
    "Anton": "Anton",
    "Noto Sans Arabic": "Noto Sans Arabic",
    "Roboto": "Roboto",
    "Open Sans": "Open Sans",
    "Lato": "Lato",
    "Montserrat": "Montserrat",
    "Poppins": "Poppins",
    "Oswald": "Oswald",
    "Raleway": "Raleway",
    "Nunito": "Nunito",
    "Inter": "Inter",
    "Ubuntu": "Ubuntu",
    "Merriweather": "Merriweather",
    "Playfair Display": "Playfair Display",
    "Bebas Neue": "Bebas Neue",
    "Barlow": "Barlow",
    "Rubik": "Rubik",
    "Work Sans": "Work Sans",
    "DM Sans": "DM Sans",
    "Archivo": "Archivo",
    "Fira Sans": "Fira Sans",
    "Source Sans 3": "Source Sans 3",
    "Dancing Script": "Dancing Script",
    "Pacifico": "Pacifico",
    "Lobster": "Lobster",
    "Abril Fatface": "Abril Fatface",
}
_PACKAGED_FONTS_DIR = Path(__file__).resolve().parents[2] / "fonts"


class VideoExportError(RuntimeError):
    """Raised when a captioned video cannot be rendered."""


_TIMING_EPSILON = 0.001


def _is_rtl_text(value: str) -> bool:
    return any("\u0590" <= char <= "\u08ff" for char in value)


def _ass_time(seconds: float) -> str:
    seconds = max(0.0, seconds)
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    remaining = seconds % 60
    return f"{hours}:{minutes:02d}:{remaining:05.2f}"


def _ass_color(value: str) -> str:
    if not _HEX_COLOR.fullmatch(value):
        raise VideoExportError("Caption color is invalid")
    red, green, blue = value[1:3], value[3:5], value[5:7]
    return f"&H{blue}{green}{red}&"


def _ass_color_with_alpha(value: str, alpha: int) -> str:
    color = _ass_color(value)
    return f"&H{alpha:02X}{color[2:]}"


def _ass_text(value: str) -> str:
    return value.replace("\\", r"\\").replace("{", r"\{").replace("}", r"\}").replace("\r", "").replace("\n", r"\N")


def _display_text(value: str, text_case: str) -> str:
    if text_case == "uppercase":
        return value.upper()
    if text_case == "lowercase":
        return value.lower()
    return value


def _font_name(font_family: str, font_weight: int) -> str:
    base_name = _FONT_NAMES.get(font_family)
    if base_name is None:
        base_name = font_family if _SAFE_FONT_NAME.fullmatch(font_family) else "Arial"
    if font_weight >= 800 and base_name == "Arial":
        return "Arial Black"
    if font_weight >= 600 and base_name in {"Arial", "Times New Roman", "Courier New"}:
        return f"{base_name} Bold"
    return base_name


def _render_style(style: CaptionExportStyle, text: str) -> CaptionExportStyle:
    if _is_rtl_text(text) and style.font_family in {"sans-serif", "Arial", "Arial Bold"}:
        return style.model_copy(update={"font_family": "Noto Sans Arabic"})
    return style


def _alignment(text_align: str) -> int:
    return {"left": 4, "center": 5, "right": 6}.get(text_align, 5)


def _get_transition_override(transition: str | None, x: int, y: int, video_width: int, video_height: int, is_entry_frame: bool) -> str:
    """Generates ASS override tags for enter transition effects only on initial chunk entry frame."""
    if not transition or transition in {"None", "Cut"}:
        return ""

    if transition == "Fade":
        return r"\fad(150,0)" if is_entry_frame else ""

    if transition == "Pop":
        return r"\fscx60\fscy60\t(0,120,\fscx115\fscy115)\t(120,200,\fscx100\fscy100)" if is_entry_frame else ""

    if transition == "Zoom":
        return r"\fscx30\fscy30\t(0,180,\fscx100\fscy100)" if is_entry_frame else ""

    if transition == "Focus":
        return r"\blur12\t(0,180,\blur0)" if is_entry_frame else ""

    if transition == "Scale":
        return r"\fscy0\t(0,180,\fscy100)" if is_entry_frame else ""

    if transition == "Bounce":
        return r"\fscx75\fscy75\t(0,100,\fscx110\fscy110)\t(100,220,\fscx100\fscy100)" if is_entry_frame else ""

    if transition == "Word Pop":
        return r"\fscx70\fscy70\t(0,120,\fscx100\fscy100)" if is_entry_frame else ""

    if transition == "Slide L/R":
        if is_entry_frame:
            start_x = max(0, x - int(video_width * 0.15))
            return f"\\move({start_x}, {y}, {x}, {y}, 0, 180)"
        return ""

    if transition == "Slide U/D":
        if is_entry_frame:
            start_y = min(video_height, y + int(video_height * 0.08))
            return f"\\move({x}, {start_y}, {x}, {y}, 0, 180)"
        return ""

    return ""


def _format_word_text(
    word: ExportCaptionWord,
    is_active: bool,
    word_index: int,
    word_count: int,
    style: CaptionExportStyle,
    scale_factor: float,
    hide_if_custom_moved: bool = False,
    shadow_only: bool = False,
) -> str:
    """Formats individual word with exact font, size, and highlight colors matched to Frontend UI."""
    has_custom_pos = word.position_x is not None and word.position_y is not None

    if hide_if_custom_moved and has_custom_pos:
        return r"{\1a&HFF&\2a&HFF&\3a&HFF&\4a&HFF&}" + _ass_text(_display_text(word.word, style.text_case))

    text = _ass_text(_display_text(word.word, style.text_case))
    f_family = word.font_family or style.font_family
    f_weight = word.font_weight if word.font_weight is not None else style.font_weight
    f_name = _font_name(f_family, f_weight)

    base_size = word.text_size if word.text_size is not None else style.text_size
    t_size = base_size * scale_factor

    if word.color:
        color = _ass_color(word.color)
    else:
        if style.word_layout == "alternate-color" and word_index % 2 == 1:
            color = _ass_color(style.emphasis_color)
        elif style.word_layout == "staggered" and word_index % 2 == 0:
            color = _ass_color(style.emphasis_color)
        else:
            color = _ass_color(style.emphasis_color if is_active else style.primary_color)

    visual_scale = 1.0
    visual_weight = f_weight
    if style.word_layout == "center-pop" and word_index == word_count // 2:
        visual_scale = 1.4
        visual_weight = 900
        color = _ass_color(word.color or style.emphasis_color)
    elif style.word_layout == "first-pop" and word_index == 0:
        visual_scale = 1.4
        visual_weight = 900
        color = _ass_color(word.color or style.emphasis_color)
    elif style.word_layout == "last-pop" and word_index == word_count - 1:
        visual_scale = 1.4
        visual_weight = 900
        color = _ass_color(word.color or style.emphasis_color)
    elif style.word_layout == "alternate-color" and word_index == word_count // 2:
        visual_scale = 1.2
        visual_weight = 900
    elif style.word_layout == "staggered":
        visual_scale = 1.2 if word_index % 2 == 0 else 0.85
        if word_index % 2 == 0:
            visual_weight = 900

    bold = -1 if visual_weight >= 600 else 0
    scale_tag = f"\\fscx{visual_scale * 100:.0f}\\fscy{visual_scale * 100:.0f}" if visual_scale != 1 else ""
    if shadow_only:
        shadow_color = _ass_color(style.shadow_color)
        blur_tag = f"\\blur{style.shadow_blur:.2f}" if style.shadow_blur > 0 else ""
        override = (
            f"\\fn{f_name}\\fs{t_size:.2f}\\b{bold}\\1c{shadow_color}"
            f"\\1a&H00&\\3a&HFF&\\4a&HFF&{scale_tag}{blur_tag}"
        )
    else:
        override = f"\\fn{f_name}\\fs{t_size:.2f}\\b{bold}\\1c{color}\\1a&H00&{scale_tag}"
    return f"{{{override}}}{text}"


def _dialogue(
    start: float,
    end: float,
    text: str,
    style: CaptionExportStyle,
    color: str,
    video_width: int,
    video_height: int,
    position_x: float | None = None,
    position_y: float | None = None,
    transition: str | None = None,
    is_entry_frame: bool = False,
    shadow_only: bool = False,
) -> str:
    alignment = _alignment(style.text_align)

    requested_x = style.caption_position_x if position_x is None else position_x
    requested_y = style.caption_position_y if position_y is None else position_y

    font_name = _font_name(style.font_family, style.font_weight)
    bold = -1 if style.font_weight >= 600 else 0

    scale_factor = video_height / 1080.0
    font_size = style.text_size * scale_factor

    x_percent = max(0.0, min(100.0, requested_x))
    y_percent = max(0.0, min(100.0, requested_y))

    x = round((x_percent / 100.0) * video_width)
    y = round((y_percent / 100.0) * video_height)
    letter_spacing = style.letter_spacing * scale_factor

    transition_tag = _get_transition_override(transition, x, y, video_width, video_height, is_entry_frame)
    
    # \move tag strictly used without \pos tag during entrance frame
    if r"\move(" in transition_tag:
        pos_tag = ""
    else:
        pos_tag = f"\\pos({x},{y})"

    background_alpha = round(255 * (1 - style.background_opacity / 100))
    if shadow_only:
        override = (
            f"{{\\an{alignment}{pos_tag}\\fn{font_name}\\fs{font_size:.2f}"
            f"\\fsp{letter_spacing:.2f}\\b{bold}\\1c{_ass_color(style.shadow_color)}"
            f"\\1a&H00&\\3a&HFF&\\4a&HFF&\\shad2.00\\blur{style.shadow_blur:.2f}}}"
        )
        return f"Dialogue: 0,{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{override}{text}"
    background_tag = (
        f"\\4c{_ass_color_with_alpha(style.background_color, background_alpha)}"
        if style.background_opacity > 0
        else "\\4a&HFF&"
    )
    override = (
        f"{{\\an{alignment}{pos_tag}{transition_tag}\\fn{font_name}"
        f"\\fs{font_size:.2f}\\fsp{letter_spacing:.2f}\\b{bold}\\1c{color}"
        f"\\3c{_ass_color(style.outline_color)}\\bord{style.outline_width:.2f}"
        f"{background_tag}\\shad0.00\\blur0}}"
    )
    return f"Dialogue: 1,{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{override}{text}"


def build_ass(
    captions: Iterable[ExportCaptionSegment],
    style: CaptionExportStyle,
    video_width: int,
    video_height: int,
) -> str:
    default_font = _font_name(style.font_family, style.font_weight)
    scale_factor = video_height / 1080.0
    default_font_size = style.text_size * scale_factor
    default_bold = -1 if style.font_weight >= 600 else 0
    default_primary = _ass_color(style.primary_color)
    default_outline = _ass_color(style.outline_color)
    default_background = _ass_color_with_alpha(
        style.background_color,
        round(255 * (1 - style.background_opacity / 100)),
    )
    default_shadow = 0
    border_style = 3 if style.background_opacity > 0 else 1

    active_transition = getattr(style, "active_transition", "Fade")

    lines = [
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {video_width}",
        f"PlayResY: {video_height}",
        "WrapStyle: 2",
        "ScaledBorderAndShadow: yes",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Default,{default_font},{default_font_size:.2f},{default_primary},{default_primary},{default_outline},{default_background},{default_bold},0,0,0,100,100,{style.letter_spacing * scale_factor:.2f},0,{border_style},{style.outline_width * scale_factor:.2f},{default_shadow * scale_factor:.2f},{_alignment(style.text_align)},10,10,10,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    primary = _ass_color(style.primary_color)

    ordered_captions = sorted(captions, key=lambda item: (item.start, item.end))
    for segment in ordered_captions:
        if not math.isfinite(segment.start) or not math.isfinite(segment.end) or segment.end <= segment.start:
            raise VideoExportError("Caption timing is invalid")

        segment_style = _render_style(style, segment.text)
        words = []
        for word in segment.words:
            if (
                not math.isfinite(word.start)
                or not math.isfinite(word.end)
                or word.end <= word.start
                or word.start < segment.start - _TIMING_EPSILON
                or word.end > segment.end + _TIMING_EPSILON
                or not word.word.strip()
            ):
                raise VideoExportError("Caption word timing is invalid")
            words.append(word)
        words.sort(key=lambda item: (item.start, item.end))

        if words:
            for chunk_start in range(0, len(words), segment_style.words_per_page):
                chunk = words[chunk_start : chunk_start + segment_style.words_per_page]

                for active_index, active_word in enumerate(chunk):
                    highlighted = [
                        _format_word_text(
                            w,
                            index == active_index,
                            index,
                            len(chunk),
                            segment_style,
                            scale_factor,
                            hide_if_custom_moved=True,
                        )
                        for index, w in enumerate(chunk)
                    ]

                    is_rtl = _is_rtl_text(" ".join(w.word for w in chunk))
                    ordered = list(reversed(highlighted)) if is_rtl else highlighted
                    line_text = ("\u200f" if is_rtl else "") + _wrap_words(ordered, segment_style.words_per_line)
                    shadow_words = [
                        _format_word_text(
                            w,
                            index == active_index,
                            index,
                            len(chunk),
                            segment_style,
                            scale_factor,
                            hide_if_custom_moved=True,
                            shadow_only=True,
                        )
                        for index, w in enumerate(chunk)
                    ]
                    ordered_shadow = list(reversed(shadow_words)) if is_rtl else shadow_words
                    shadow_line_text = ("\u200f" if is_rtl else "") + _wrap_words(ordered_shadow, segment_style.words_per_line)
                    # Staggered keeps inline shaping and spacing; its frontend vertical
                    # offsets are unsupported by a single ASS event.

                    # Animate transition ONLY on sentence entry (active_index == 0) to eliminate blip/flicker
                    is_entry = active_index == 0 or active_transition == "Word Pop"

                    if segment_style.text_shadow:
                        lines.append(
                            _dialogue(
                                active_word.start,
                                active_word.end,
                                shadow_line_text,
                                segment_style,
                                primary,
                                video_width,
                                video_height,
                                segment.position_x,
                                segment.position_y,
                                shadow_only=True,
                            )
                        )
                    lines.append(
                        _dialogue(
                            active_word.start,
                            active_word.end,
                            line_text,
                            segment_style,
                            primary,
                            video_width,
                            video_height,
                            segment.position_x,
                            segment.position_y,
                            transition=active_transition,
                            is_entry_frame=is_entry,
                        )
                    )

                    for w in chunk:
                        if w.position_x is not None and w.position_y is not None:
                            word_is_active = w.start <= active_word.start < w.end
                            standalone_text = _format_word_text(
                                w,
                                is_active=word_is_active,
                                word_index=chunk.index(w),
                                word_count=len(chunk),
                                style=segment_style,
                                scale_factor=scale_factor,
                                hide_if_custom_moved=False,
                            )
                            if segment_style.text_shadow:
                                standalone_shadow = _format_word_text(
                                    w,
                                    is_active=word_is_active,
                                    word_index=chunk.index(w),
                                    word_count=len(chunk),
                                    style=segment_style,
                                    scale_factor=scale_factor,
                                    hide_if_custom_moved=False,
                                    shadow_only=True,
                                )
                                lines.append(
                                    _dialogue(
                                        active_word.start,
                                        active_word.end,
                                        standalone_shadow,
                                        segment_style,
                                        primary,
                                        video_width,
                                        video_height,
                                        w.position_x,
                                        w.position_y,
                                        shadow_only=True,
                                    )
                                )
                            lines.append(
                                _dialogue(
                                    active_word.start,
                                    active_word.end,
                                    standalone_text,
                                    segment_style,
                                    primary,
                                    video_width,
                                    video_height,
                                    w.position_x,
                                    w.position_y,
                                    transition=active_transition,
                                    is_entry_frame=is_entry,
                                )
                            )
        else:
            fallback_word = ExportCaptionWord(word=segment.text, start=segment.start, end=segment.end)
            plain_text = (
                ("\u200f" if _is_rtl_text(segment.text) else "")
                + _ass_text(_display_text(segment.text, segment_style.text_case))
            )
            if segment_style.text_shadow:
                lines.append(
                    _dialogue(
                        segment.start,
                        segment.end,
                        plain_text,
                        segment_style,
                        primary,
                        video_width,
                        video_height,
                        segment.position_x,
                        segment.position_y,
                        shadow_only=True,
                    )
                )
            lines.append(
                _dialogue(
                    segment.start,
                    segment.end,
                    plain_text,
                    segment_style,
                    primary,
                    video_width,
                    video_height,
                    segment.position_x,
                    segment.position_y,
                    transition=active_transition,
                    is_entry_frame=True,
                )
            )

    return "\n".join(lines) + "\n"


def _wrap_words(words: list[str], words_per_line: int) -> str:
    return r"\N".join(
        " ".join(words[index : index + words_per_line])
        for index in range(0, len(words), words_per_line)
    )


def _filter_path(path: Path) -> str:
    return str(path).replace("\\", "/").replace(":", r"\:")


def probe_video_dimensions(
    input_path: Path,
    ffprobe_binary: str = "ffprobe",
) -> tuple[int, int]:
    try:
        result = subprocess.run(
            [
                ffprobe_binary,
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height",
                "-of",
                "csv=p=0:s=x",
                str(input_path),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=30,
        )
        width, height = (int(value) for value in result.stdout.strip().split("x", 1))
    except (FileNotFoundError, subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError) as exc:
        raise VideoExportError("Unable to read video dimensions") from exc
    if width <= 0 or height <= 0:
        raise VideoExportError("Video dimensions are invalid")
    return width, height


def render_captioned_video(
    input_path: Path,
    ass_path: Path | None,
    output_path: Path,
    ffmpeg_binary: str = "ffmpeg",
    fonts_dir: Path | None = None,
) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg_args = [
        ffmpeg_binary,
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(input_path),
    ]
    if ass_path is not None:
        resolved_fonts_dir = fonts_dir or ass_path.parent / "fonts"
        if not resolved_fonts_dir.is_dir() and _PACKAGED_FONTS_DIR.is_dir():
            resolved_fonts_dir = _PACKAGED_FONTS_DIR
        subtitle_filter = f"ass=filename='{_filter_path(ass_path)}'"
        if resolved_fonts_dir.is_dir():
            subtitle_filter += f":fontsdir='{_filter_path(resolved_fonts_dir)}'"
        ffmpeg_args.extend(["-vf", subtitle_filter])
    ffmpeg_args.extend(
        [
            "-map",
            "0:v:0",
            "-map",
            "0:a?",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "18",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            "-y",
            str(output_path),
        ]
    )
    try:
        subprocess.run(
            ffmpeg_args,
            check=True,
            capture_output=True,
            text=True,
            timeout=3600,
        )
    except FileNotFoundError as exc:
        raise VideoExportError("FFmpeg is not installed or configured") from exc
    except subprocess.TimeoutExpired as exc:
        raise VideoExportError("Captioned video export timed out") from exc
    except subprocess.CalledProcessError as exc:
        detail = (exc.stderr or "").strip()
        raise VideoExportError(f"Captioned video export failed{': ' + detail if detail else ''}") from exc
    if not output_path.is_file() or output_path.stat().st_size == 0:
        raise VideoExportError("Captioned video export produced no output")