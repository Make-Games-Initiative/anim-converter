# animation-converter

A desktop tool for retargeting skeletal animations onto a rigged character and exporting
the result as a single GLB. Built with Tauri 2 (Rust backend), React, TypeScript and
Babylon.js.

## What it does

1. Load a rigged character model (`.glb`, `.gltf` or `.fbx`).
2. Pick a folder of animation files. The folder is scanned recursively for `.fbx`, `.glb`,
   `.gltf` and `.bvh` files.
3. The app suggests a bone mapping between the animation skeleton and the model skeleton,
   using name similarity and hierarchy structure. You can edit the mapping; edits are
   cached per rig.
4. Preview any animation on the model in the 3D viewport.
5. In "Character" mode (toolbar toggle), assign animations to named slots (`idle`, `walk`, `attack_melee`, `attack_ranged`,
   `hit`, `death`, `buff`, `victory`; `idle`, `walk` and `death` are required).
6. Export one GLB containing the model and every assigned animation as a named clip.

FBX files are converted to GLB with the FBX2glTF command-line tool, run as a Tauri sidecar.

## Requirements

- Rust (stable) and Node.js 20+
- Tauri v2 system dependencies for your platform: https://v2.tauri.app/start/prerequisites/
- The FBX2glTF binary (https://github.com/facebookincubator/FBX2glTF; not included). The
  FBX2glTF source is BSD-licensed, but its binaries statically link the Autodesk FBX SDK,
  so redistributing a release bundle that contains the sidecar is subject to Autodesk's
  FBX SDK license. Place it at `src-tauri/binaries/FBX2glTF-<target-triple>`, for example
  `src-tauri/binaries/FBX2glTF-x86_64-unknown-linux-gnu` or
  `src-tauri/binaries/FBX2glTF-x86_64-pc-windows-msvc.exe`. Tauri requires this file to
  exist at build time. Print your target triple with `rustc -vV`.
- Your own rigged character model (FBX or GLB) and animation files. No model or animation
  assets are included in this repository.

## Build and run

```bash
npm install
npm run tauri dev      # development
npm run tauri build    # release bundle
```

Run the Rust tests:

```bash
cd src-tauri
cargo test
```

One skeleton test reads a real GLB file when `ANIMATION_CONVERTER_TEST_GLB` is set to its
path, and is skipped otherwise.

## Example

1. Click **Load Model** and choose `character.fbx`.
2. Click **Select Animation Folder** and choose a folder such as `animations/` that contains `Idle.fbx`, `Walk.fbx` and
   `Death.fbx`.
3. Review the suggested bone mapping, then click an animation to preview it.
4. Switch to **Character** mode and assign `Idle.fbx` to `idle`, `Walk.fbx` to `walk` and `Death.fbx` to `death`.
5. Click the export button and save the GLB.

## Security model

The app is a local file tool: it reads models and animation folders from wherever you
point it and writes the exported GLB wherever you choose. For that reason the Tauri
filesystem and asset-protocol scopes allow any path (`src-tauri/capabilities/default.json`
and `src-tauri/tauri.conf.json`). The webview runs under a Content Security Policy that
only allows the app's own scripts and local `asset:`/`blob:`/`data:` resources; it makes
no network requests.

## License

MIT. See `LICENSE`.
