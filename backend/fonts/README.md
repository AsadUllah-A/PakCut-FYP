# Caption export fonts

`NotoSansArabic.ttf` is packaged for Urdu and Arabic-script caption export.
It is the variable Noto Sans Arabic font from the official Google Fonts
repository and is distributed under the accompanying SIL Open Font License.

The export service automatically passes this directory to FFmpeg/libass as
`fontsdir` when an export-local `fonts` directory is not present. Production
deployments must preserve `backend/fonts/NotoSansArabic.ttf` in the deployed
backend image or mount an equivalent directory containing a font with the
family name `Noto Sans Arabic`.
