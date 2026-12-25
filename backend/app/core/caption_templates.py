CAPTION_TEMPLATE_IDS = frozenset(
    {
        "liquid",
        "neon",
        "silver-chrome",
        "pixelated",
        "retro",
        "impact",
        "bubble",
        "cinematic",
        "documentary",
        "minimal",
        "podcast",
        "staggered",
        "highlighter",
        "comic",
        "study",
        "sports",
        "luxury",
        "darkstory",
        "terminal",
        "news",
        "festive",
        "sunset",
        "mintpill",
        "streetposter",
        "taglabel",
        "lavender",
        "cyberyellow",
        "vintagefilm",
        "candypop",
        "slidestory",
        "iceblue",
        "hustlegold",
        "whisper",
        "redalert",
        "noun_pop",
        "word_layers",
    }
)

# Templates that draw Roman Urdu and Urdu together. They need the enrichment job
# (roman_text / urdu_text) before they can be previewed or exported completely.
ENRICHED_CAPTION_TEMPLATE_NAMES = {
    "noun_pop": "Noun Pop",
    "word_layers": "Word Layers",
}
