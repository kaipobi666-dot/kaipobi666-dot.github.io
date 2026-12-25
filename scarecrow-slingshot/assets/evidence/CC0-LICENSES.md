# CC0 free-model evidence — imp + farm props (2026-12-25)

Checked on the source pages on 2026-12-25. No paid Tripo was used for these five models.
Both sources are CC0 1.0 Universal (public domain): personal/commercial use, modification
and redistribution allowed, no attribution required. Credit is kept here anyway.

## Small demon (imp) — `assets/models/demon.glb`
- Model: "Imp Creature" (stylized red imp, bat wings, curved horns), generated with Mint Modeler.
- Source page: https://mint.gg/free-3d-models/imp-creature
- Download used: https://mint.gg/free-3d-models/download/imp-creature.glb
- License stated on page: "Free under CC0 1.0: no account, no attribution, commercial use allowed";
  "released under CC0 1.0 Universal, which allows personal and commercial use, editing and
  redistribution with no attribution and no royalty".
- Original file: 1,389,956 bytes, 19,474 triangles, sha256
  `dcfa34826b9ccb832338c9409ff70447dc4514c827a250582c0b58b6a8e0d11d`
- Shipped file is an optimized copy (CC0 permits modification): diffuse texture 2048→512,
  ORM/normal textures removed (the game loader disables them anyway), 732,348 bytes, sha256
  `6b1171bb5786a728745619cd5f95eecdb062c23108548f760ad62ce908a108de`

## Farm props — fence / haystack / tree / pumpkin
- Pack: Kenney "Graveyard Kit" 5.0 (90 assets, released 2022-06-05, updated 2025-10-17).
- Source page: https://kenney.nl/assets/graveyard-kit (page states "CC0 License")
- Kenney support page: "all game assets on the asset pages are public domain licensed (CC0).
  You're free to use them, even in commercial projects." https://kenney.nl/support
- The pack's own LICENSE file is preserved next to this file
  (`KENNEY-GRAVEYARD-KIT-LICENSE.txt`): "License: (Creative Commons Zero, CC0) …
  You can use this content for personal, educational, and commercial purposes."
- Files taken unchanged from the pack's `Models/GLB format/` (downloaded via the
  corevault mirror of the same pack because Kenney's site download is a JS flow;
  GLB files unmodified, hashes below), plus the shared `Textures/colormap.png`
  they reference (identical in all four, placed at `assets/models/Textures/colormap.png`):

| In game | Pack file | Bytes | sha256 |
|---|---|---|---|
| `fence.glb` | fence.glb | 40,020 | `f822b39a56f1a4b55957845976b1803230fca0df1c99fa41b3986fdc8c9a8332` |
| `haystack.glb` | hay-bale.glb | 17,828 | `675d70aab70a1ad6792d347183cdf0cf1de5c342863c0e03128cd31ed2a5963a` |
| `tree.glb` | pine.glb | 35,920 | `0bd5e72e2aa430e74625b3a11bd809c669c7cc58a300b028ff06814d45c2d213` |
| `pumpkin.glb` | pumpkin-carved.glb | 46,164 | `391f55e283d8b1e8e02425a865238c285636909ef6e8bb32794136d13f881e18` |

## Rejected alternative (recorded so it is not re-picked by mistake)
- Quaternius "Ultimate Monsters" demon/imp: older pages/mirrors say CC0, but the current
  Quaternius Asset License (QAL v1.0, updated 2026-08-28, https://quaternius.com/license.html)
  allows free commercial use in games with no credit, yet forbids reselling/redistributing
  the assets themselves. CC0 sources above were preferred to keep redistribution unambiguous.

## Tripothon disclosure note
These five models are NOT Tripo-generated. The hero/ghost/skeleton/boss remain Tripo (H2.5).
If the jam requires Tripo assets/evidence for every model, this substitution must be
disclosed to / cleared with the organizers before submission, or the imp/props must be
regenerated in Tripo (free H2.5 route) and swapped back.
