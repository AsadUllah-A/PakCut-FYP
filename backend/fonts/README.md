# Caption export fonts

`NotoSansArabic.ttf` is packaged for Urdu and Arabic-script caption export.
The Google font family files in this directory provide the built-in Caption
Editor font collection. Their source and license text are recorded in
`GOOGLE_FONTS_LICENSES.md`.

The export service automatically passes this directory to FFmpeg/libass as
`fontsdir` when an export-local `fonts` directory is not present. Production
deployments must preserve the `.ttf` files in `backend/fonts` in the deployed
backend image or mount an equivalent directory containing the requested font
families.
