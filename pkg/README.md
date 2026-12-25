# Vendored Blood packages

`abi`, `ui` and the packages under `ui/`, copied from https://github.com/anomalyco/blood at tag
`v0.0.22` (commit `0d07ddcf89721ce27cff19f8a346029fc0f28937`), MIT license (`LICENSE` here).
Left out: tests with their `test_deps` and test batches, and the macOS, Windows and iOS hosts.
Nothing else is changed.

Why: `ui` fetched as a normal dependency does not build on Linux (Blood issue 229). Delete this
folder and go back to `source: .Blood` once a release fixes it.
