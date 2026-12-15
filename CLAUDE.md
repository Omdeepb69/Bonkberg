# Bonkberg — project rules

- Three.js + TypeScript + Vite, **WebGL2 only** (no WebGPU / TSL). Node + ws authoritative server.
- Art: CC0 only, each model in `assets-src/<name>/` with `LICENSE.txt`, optimized into `public/models/` with `npx gltf-transform optimize ... --compress meshopt --texture-compress webp`; record every source in `CREDITS.md`. No paid generation APIs.
- Audio is synthesized: sound effects in `src/audio.ts`, the soundtrack in `src/music.ts` (no audio files).
- Penguin model: edit `tools/make-penguin.mjs`, then rebuild `assets-src/penguin-body/penguin.glb` and optimize into `public/models/`.
- The server is the only physics authority; never send aim data before the reveal (`tools/protocol.test.mjs` checks it).
- Keep the render loop allocation-free (array mirrors, scratch vectors, pooled VFX).
- Every change: `npm run check`. Gameplay/visual changes: also `node tools/playtest.mjs ...` and look at the screenshots.
- Ask the user before changing the core concept or art direction.
