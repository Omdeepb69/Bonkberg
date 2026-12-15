# Credits

Bonkberg's game design, code, floe/sea/VFX geometry, UI, the soundtrack (an original tune, `src/music.ts`) and all sound effects were made for this project. Music and sounds are synthesized live with Web Audio; there are no audio files.

## 3D models — all CC0 1.0 (public domain)

Each model was downloaded into its own folder under `assets-src/<name>/` with a `LICENSE.txt` recording the source page and the licence field as read from that page on 2026-12-15. Optimized copies (meshopt + WebP) live in `public/models/`.

| In game | Original title | Author | Source | Licence | Changes |
| --- | --- | --- | --- | --- | --- |
| Penguin (`penguin.glb`) | Bird | Isa Lousberg | https://poly.pizza/m/5gurZ5QVlE | CC0 1.0 | Repainted as a penguin by remapping triangle UVs in its palette atlas; cartoon eyes and a pompom added as geometry; beanie + flippers split into a per-player colour material (`tools/make-penguin.mjs`) |
| Fish | Fish | Kenney | https://poly.pizza/m/HkUAXudvBt | CC0 1.0 | optimized |
| Seal stand-in | Dolphin | Quaternius | https://poly.pizza/m/3LzFgI3GLO | CC0 1.0 | recoloured grey (temporary, see README) |
| Whale (background) | Whale | Quaternius | https://poly.pizza/m/JGFwp6xWgk | CC0 1.0 | optimized |
| Islet props | Pine Tree with Snow | Quaternius | https://poly.pizza/m/17vQv2X5rh | CC0 1.0 | optimized |
| Islet props | Bush Snow | Quaternius | https://poly.pizza/m/H4IEAwYl1z | CC0 1.0 | optimized |
| Islet props | Rock Snow | Quaternius | https://poly.pizza/m/eZRzCg5BcR | CC0 1.0 | optimized |

CC0 needs no attribution; it is given anyway.

## Fonts — SIL Open Font License 1.1

- Lilita One — Juan Montoreano (`@fontsource/lilita-one`)
- Nunito — Vernon Adams, Cyreal, Jacques Le Bailly (`@fontsource-variable/nunito`)

## Code libraries

- three.js (MIT), ws (MIT), Vite (MIT), TypeScript (Apache-2.0), tsx (MIT), glTF-Transform (MIT), puppeteer-core (Apache-2.0, test tooling only)
