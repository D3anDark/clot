# Clot

A native Minecraft: Java Edition launcher for Linux, written in [Blood](https://github.com/anomalyco/blood). It draws its own window and uses no web view.

**Status: in development.** There is no release yet. Microsoft sign-in is not available yet, so the game starts with an offline profile.

## What it does

- Separate instances with Fabric, Quilt, Forge and NeoForge
- Game settings (controls, volume, FOV) shared between instances
- Search and install of mods, resource packs, shaders and modpacks
- Modpacks from Modrinth, CurseForge, FTB, ATLauncher and Technic
- `.mrpack` import and export, import from Prism Launcher

## CurseForge

- Clot has no built-in API key. Each user enters their own; it is kept in the system keyring, or in a file only that user can read, and sent only to `api.curseforge.com`.
- Files come from CurseForge's own servers. Clot does not host or mirror mods.
- When an author does not allow third-party distribution, Clot lists the file for manual download with a link to its CurseForge page.
- API responses are not cached.

This part has not been tested against the live API yet.

## Build

Needs Linux x86-64, Clang 20, a JDK and the development files of Wayland, xkbcommon, XCB, HarfBuzz, Fontconfig and FreeType. [`.github/workflows/build.yml`](.github/workflows/build.yml) lists the exact packages and steps.

## License

GPL-3.0-only, see [LICENSE](LICENSE). Clot includes code from Prism Launcher and other projects, see [NOTICE](NOTICE).

NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.
