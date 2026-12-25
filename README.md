# TITANIUM
Universal Client-Side Conversion Engine

TITANIUM runs a weighted conversion graph in the browser. It ships as a static Vite application with no API keys, account, server function, analytics, or remote file processing. Fonts, codecs and workers are served alongside the application.

## Start locally

Use Node.js 22.13+ or Node.js 24 and npm. From this directory run

```sh
npm install
npm run dev
```

For a locked install use `npm ci`. For a production build and local verification run

```sh
npm run build
npm run preview
```

The build runs strict TypeScript checks and emits `dist/`. Use HTTP on localhost or HTTPS on a host. Workers and ES modules need a web server. Opening the HTML directly from a file manager will fail.

## Workbench

1. Choose Files, Text, URL, or Units. Drop one or more files, paste data, or enter a measurement. Use **From** to override a detected type or select the source unit.
2. Open **To** and search by name, extension, or category. The list narrows to reachable destinations. Select a target to see its pipeline and available options.
3. Choose **Add step** to require a specific intermediate format. For example, select CSV and QR PNG, then add JSON and Base64 in order. Manual steps can change the meaning of the data. A shorter direct route may preserve more information.
4. Choose **Convert**, then copy text or download the output. For multiple inputs the default result is a ZIP. Select ZIP to pack originals, Merge PDFs to combine PDFs in input order, or Extract ZIP to list and download individual entries.
5. Choose a card in **Conversion Matrix** to start a new operation with a preset. Changing modes or applying a preset clears the current work. History contains only the last 25 successful operations, sizes and times in this tab. Reloading clears it.

### Input details

- **Web**. The External Link Mode option uses pasted HTML and the page URL. No remote page is fetched. QR codes encode the supplied string and have a finite byte capacity. Always inspect downloaded HTML or SVG from untrusted inputs before opening it.
- **Documents**. PDF creation reflows plain text extracted from HTML or Markdown. It does not reproduce page styling. Standard PDF text uses Helvetica. Lines requiring additional glyphs are rasterized with browser fonts. PDF text extraction requires a text layer. Select a page for raster output. Split extracts a selection such as `1,3-5` into one PDF. Encrypted documents and OCR are outside this build.
- **Data**. CSV uses a header row. XLSX reads one sheet at a time through CSV and does not preserve formulas, styling or original data types. JSON objects with nested fields use JSON strings in CSV cells. Formula-like CSV fields are escaped. XML uses @ prefixes for attributes and #text for text. Repeated tags become arrays. XML mixed-content order and namespaces may not round-trip. YAML aliases that repeat objects are rejected.
- **Images and design**. Supply one dimension to maintain aspect ratio, or both to set the exact size. The canvas limit is 40 megapixels and 16,384 pixels per side. ICO contains a PNG up to 256 pixels per side. BMP and JPEG use a white matte. AVIF encoding uses libavif via WASM. Input decoding and WebP encoding depend on browser support. Palettes are frequency-ranked color bins. Typography uses a shared configurable base for em and rem.
- **Media**. The first media conversion downloads about 31 MiB of FFmpeg WebAssembly from this deployment. Two smaller parts keep individual assets within static hosting limits. A single-thread worker avoids cross-origin isolation requirements. Video extraction requires an audio stream. Start and duration use seconds. Large files may exceed browser memory. Cancel terminates the media worker. Other jobs stop cooperatively between operations.
- **Subtitles**. JSON cues contain start and end in integer milliseconds plus text. The time shift is in milliseconds. Plain text gets three seconds per line. LRC infers end times from the next cue. Styling and timing information may be lost in simpler formats.
- **Code**. Text uses UTF-8. Raw file restores bytes with a .bin extension. JWT decoding does not authenticate the signature. MD5 and SHA-1 are for legacy checksums only.
- **Archives**. Process trusted ZIP archives only. Extraction checks a 2,000-entry and 256 MiB expanded-size limit. Password-protected and multi-volume ZIPs are unsupported. Work is in memory.
- **GIS and meshes**. CSV requires lat and lon columns in decimal degrees. The GIS bridge handles points, lines and exterior polygon rings. GPX represents polygons as tracks. The bridge keeps names and coordinates, including elevation when available. Mesh conversion fan-triangulates faces and transfers geometry without textures, materials or UVs.
- **Units**. Enter a number without a unit suffix. KB–TB are decimal, KiB–TiB binary. DD takes latitude followed by longitude. DMS uses compass directions. Unix values are seconds and local time uses the browser time zone. RGB uses 0–255, HSL uses degrees and percentages, and CMYK uses percentages.

## Architecture and testing

`src/engine/graphRouter.ts` runs Dijkstra over positive directed costs. Terminal edges can finish a route and direct-only edges require a matching source. These restrictions prevent unintended transformations through operations such as hashes. Explicit waypoints compose shortest valid legs. Each edge receives an Asset, Options and a progress callback. The runner reports weighted progress and attributes failures to the active edge. Input remains available for correction and retry.

`src/engine/converters/index.ts` builds the registry and detects file signatures. Category modules register formats and operations. To extend the graph, add a node and one edge per supported direction, then exercise the transformation with a fixture. A reverse direction is never inferred automatically.

Run browser checks with

```sh
npx playwright install chromium
npm test
```

The suite uses system Chromium at /usr/bin/chromium if installed. Set CHROMIUM_PATH to choose another executable. Tests cover the registry, actual codecs, multi-step routing, ZIP contents, local-only HTML processing, downloads and mobile input recovery. The small MP4 fixture contains black frames and a silent audio track. A nonempty smoke-test result does not guarantee fidelity for all inputs.

## Deploy

Run `npm ci && npm run build` and publish the contents of `dist/` unchanged, including the worker, WASM, JS and binary parts. The relative base supports a GitHub Pages repository subpath. Use Vite with output directory `dist` on Vercel, set the build command to `npm run build` and output directory to `dist` on Cloudflare Pages, or upload `dist` as the artifact in a GitHub Pages Actions deployment. Free-tier limits and eligibility depend on the host.

Keep third-party license notices with distributions. The build generates THIRD_PARTY_LICENSES.md for bundled packages. The separate @ffmpeg/core 0.12.10 distribution is GPL-2.0-or-later. Review [FFmpeg licensing](https://ffmpeg.org/legal.html), the [FFmpeg.wasm project and sources](https://github.com/ffmpegwasm/ffmpeg.wasm) and codec obligations before public redistribution. Provide the applicable notices and corresponding source as required by those licenses.
