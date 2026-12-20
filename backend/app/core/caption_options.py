from enum import StrEnum


class SpeakingLanguage(StrEnum):
    URDU = "urdu"
    URDU_ENGLISH_MIX = "urdu_english_mix"
    ENGLISH = "english"


class CaptionLanguage(StrEnum):
    URDU = "urdu"
    ROMAN_URDU = "roman_urdu"
    ENGLISH = "english"


def method_for_caption_language(caption_language: CaptionLanguage) -> str:
    if caption_language in (CaptionLanguage.URDU, CaptionLanguage.ENGLISH):
        return "direct"
    if caption_language is CaptionLanguage.ROMAN_URDU:
        return "transliterate"
    raise ValueError(f"Unsupported caption language: {caption_language}")


def resolve_caption_options(
    method: str | None,
    caption_language: CaptionLanguage | None,
) -> tuple[str, CaptionLanguage]:
    if caption_language is None:
        resolved_language = (
            CaptionLanguage.ROMAN_URDU
            if method in (None, "transliterate")
            else CaptionLanguage.URDU
        )
    else:
        resolved_language = caption_language

    resolved_method = method_for_caption_language(resolved_language)
    if method is not None and method != resolved_method:
        raise ValueError("method conflicts with caption_language")
    return resolved_method, resolved_language
