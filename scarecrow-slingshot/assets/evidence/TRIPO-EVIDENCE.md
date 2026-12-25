# Tripo Usage Evidence — Chapter Zero

All models generated in **Tripo Studio** (Text to 3D, H2.5 model) on **2026-12-23**,
exported as GLB on the free plan (H2.5 export, free tier), then optimized locally
with glTF-Transform (textures resized to 1024 + WebP, geometry quantization, no
triangle reduction) for web delivery. Original downloads are retained by the developer.

| Asset | Tripo asset ID | Studio link | Prompt | Raw GLB | Optimized GLB |
|---|---|---|---|---|---|
| Scarecrow hero | daa87d96-560e-48e5-8c7a-58640d49d6fd | https://studio.tripo3d.ai/zh/workspace/generate/daa87d96-560e-48e5-8c7a-58640d49d6fd | stylized game character, a brave scarecrow hero holding a wooden slingshot, straw hat with red band, patched blue overalls, straw hands and feet, cute but slightly dark Halloween style, full body, T-pose, clean topology, game-ready low poly, vibrant colors | 11.57 MB | assets/models/scarecrow.glb (653 KB) |
| Demon-king boss | c6e636f2-bf84-4394-b8d7-79d9074d4d38 | https://studio.tripo3d.ai/zh/workspace/generate/c6e636f2-bf84-4394-b8d7-79d9074d4d38 | giant demon king boss, muscular red demon with huge curved horns, bat wings, glowing orange eyes, dark armor plates, menacing grin, full body T-pose, stylized game character, clean topology, game-ready | 11.11 MB | assets/models/boss.glb (646 KB) |
| Ghost | fa5ff0bc-2fd7-4d93-a404-a44d1b9565ac | https://studio.tripo3d.ai/zh/workspace/generate/fa5ff0bc-2fd7-4d93-a404-a44d1b9565ac | cute spooky ghost enemy, floating white sheet ghost with tattered bottom, glowing blue eyes, small arms, Halloween game character, full body, stylized, game-ready low poly | 6.78 MB | assets/models/ghost.glb (494 KB) |
| Skeleton warrior | e4964033-c710-4a3c-b4b7-92a782a05793 | https://studio.tripo3d.ai/zh/workspace/generate/e4964033-c710-4a3c-b4b7-92a782a05793 | skeleton warrior enemy holding a rusty sword and wooden shield, cracked skull with glowing green eyes, tattered brown cloak, full body T-pose, stylized game character, game-ready low poly | 12.01 MB | assets/models/skeleton.glb (711 KB) |

Non-Tripo models now in-game (updated 2026-12-25, no longer placeholders):
- Small demon imp (`assets/models/demon.glb`, Mint CC0) and farm props
  fence/haystack/tree/pumpkin (Kenney Graveyard Kit CC0). Full source, license and
  hash evidence: `../cc0-evidence/LICENSES.md`. These five are NOT Tripo-generated;
  disclose to / clear with Tripothon organizers before submission, or regenerate
  them via the free Tripo H2.5 route and swap back.

Notes:
- Models are static T-pose meshes (no skeleton/animation); in-game motion is procedural
  (bobbing, lean, hit-flash) until rigging is added.
- Free-plan outputs are public/CC0-like per Tripo terms 5.2.1; licensing clarification
  with the jam organizers is planned before submission (see PLAN.md risk #1).
