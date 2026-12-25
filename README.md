# TITANIUM
Universal Conversion Engine

A React + TypeScript workbench, Express API, and native conversion workers. One container serves the production UI and API on the same origin. No database, third-party conversion service or account is required. This edition sends files to the configured backend. Unit calculations, single text-case operations and direct JWT decoding run in the browser.

## Quick start

From the directory containing this README, use Docker with Compose v2.

```sh
docker compose up --build
```

Visit http://localhost:8080. Check http://localhost:8080/api/health for readiness. To use a different host port, run `TITANIUM_PORT=8088 docker compose up --build`. Run `docker compose down` to stop it. The first build downloads the native tools and fonts. Allow several GB for Docker layers. The example service caps memory at 3 GiB and uses up to 2 GiB of that for temporary files on tmpfs. Increase the limits or lower concurrency if working with larger documents.

## Workbench

- Select Files, Text, URL or Units. Override detection with **From** when the input is ambiguous. Choose an output with **To** or select a preset under Conversion Matrix.
- The workbench shows the shortest compatible pipeline. Use **Add step** to require a bridge, such as WAV between MP4 and MP3. Additional steps may lose data. The router calculates a minimum-cost path for each leg. The server recalculates every route.
- Upload a DOCX, XLSX or PPTX and choose PNG to render a page through LibreOffice and Poppler. The page number is one-based. **Split PDF** extracts a range into one PDF. **Merge PDF** uses input order. Rotation is clockwise.
- Width and height are pixels. Supply only one to keep proportions. ICO output is bounded to 256 pixels. Quality controls lossy image encoders. Palette extraction returns up to eight frequency-ranked color bins.
- Media start and duration use seconds. Bitrates use kbps. Select PNG on a video to capture a frame. Extraction requires a source audio track. GIF is silent.
- Subtitle offsets use milliseconds. JSON cues have start and end in milliseconds and a text field. Plain lines receive three seconds each. LRC derives end times from subsequent cues.
- Multiple independent conversions produce a ZIP. Choose ZIP or TAR.GZ as the target to package originals. Select **Extract files** on one archive to download individual entries. Reset releases the current archive on the server.
- Unit values omit the suffix. Digital storage uses decimal KB to TB and binary KiB to TiB. For coordinates use latitude then longitude, or DMS with compass directions. Unix time uses seconds. Local time uses the browser timezone in the UI and UTC in a direct backend request.

## Architecture

The API publishes the actual format registry and conversion costs. The browser imports the same TypeScript pathfinding implementation and the small local converters from the backend source tree. Keep both folders under the same parent. Each directed edge includes its engine, label, positive cost, scope and async implementation. Dijkstra tracks terminal outputs separately so an operation such as a checksum cannot silently become an intermediate format. A direct-only edge requires the current source as its starting point.

Express accepts streamed multipart uploads with Multer. A bounded FIFO queue forks a worker per active job. Workers communicate via process messages, which the API relays as server-sent events. Native command arguments use arrays and generated filenames with no shell. Media inputs and results are file-backed. Parsed text, images, spreadsheets and PDF edits can still require significant memory. The job directory is private, and the worker removes inputs and intermediate files before publishing ready results.

| Component | Implementation |
| --- | --- |
| Web and links | Bounded HTTP(S) fetch, JSDOM, Turndown, Marked, Chromium and QRCode |
| Documents | LibreOffice Writer, Calc and Impress, Poppler and pdf-lib |
| Data | Papa Parse, SheetJS, js-yaml and XML DOM |
| Raster and vector | Sharp, ImageMagick, SVG rasterization and TypeScript color grouping |
| Audio and video | ffprobe metadata and FFmpeg native encoding with progress |
| Subtitles | TypeScript timestamp parsing, validation and cue formatting |
| Code | Node crypto, byte encoders, QR, JWT inspection and case conversion |
| Archives | Archiver, Unzipper, tar-stream and zlib |
| GIS and meshes | Coordinate and geometry parsers for GeoJSON, KML, GPX, CSV, OBJ and STL |
| Units and science | Shared TypeScript conversion functions for physical, digital, color, typography, coordinates and time |

## HTTP API

Use the same origin as the application. After creation send the returned token as an Authorization header with the Bearer scheme. Keep it out of URLs and logs. Job identifiers alone do not grant access.

| Method and path | Behavior |
| --- | --- |
| GET /api/health | Readiness |
| GET /api/catalog | Nodes, edges, byte limit and TTL |
| POST /api/jobs | JSON plan, returns id, token, paths and TTL |
| POST /api/jobs/{id}/files | Multipart body with one files part per source in order, known Content-Length required |
| GET /api/jobs/{id}/events | SSE with recent-event replay, closes after ready or failed |
| GET /api/jobs/{id} | Current status, progress and result metadata |
| GET /api/jobs/{id}/download/{index} | Protected attachment stream, indexed from zero |
| DELETE /api/jobs/{id} | Cancel and delete |

A creation request can be as small as

```json
{"sources":["docx"],"to":"png","options":{"page":1}}
```

A custom audio pipeline can use

```json
{"sources":["mp4"],"via":["wav"],"to":"mp3","options":{"start":1,"duration":10,"bitrate":192}}
```

The optional via array accepts up to four input formats. Use identifiers from the catalog, including md, txt, jpg, stlb, tar.gz, extract, split, rotate and merge. Validated options are width, height, quality, page, pages, sheet, angle, offset, duration, start, bitrate and fontSize. A ready event contains an outputs array with name, format, size and index. Event phases are uploading, queued, converting, ready and failed. Progress ranges from 0 to 1 within the active stage. The UI uses browser transfer events for actual upload and download byte progress. The API supports streaming authenticated fetch for SSE.

## Operations and security

| Variable | Default | Meaning |
| --- | --- | --- |
| PORT | 8080 | Container HTTP listener |
| JOB_TTL_SECONDS | 900 | Idle upload and finished-result retention |
| JOB_TIMEOUT_SECONDS | 300 | Per-worker runtime limit |
| JOB_CONCURRENCY | 2 | Parallel workers |
| MAX_UPLOAD_MB | 128 | Combined upload limit in MiB |
| CHROMIUM_PATH | /usr/bin/chromium | Chromium executable |
| TITANIUM_EGRESS_PROXY | unset | Optional trusted forward proxy for restricted networks |

The deployment accepts 20 files per job. Text input is limited to 16 MiB, parsed XML to 8 million characters, rasters to 40 MP, archives to 1,000 entries and expanded results to 256 MiB. Extracted content is stored under generated paths. Detected signatures are checked against declared types for structured binaries, with UTF-8 and type-specific checks for text. Raw file mode treats bytes as opaque. Native subprocesses use a restricted environment. Each worker has its own temporary profile. The server automatically sweeps expired jobs under /tmp/titanium-jobs and clears stale jobs at startup. A regular UI download deletes the remote job as soon as the browser holds the result.

Network requests allow public HTTP and HTTPS destinations on default ports. Direct requests pin resolved public IPs and recheck redirects. The optional forward proxy must enforce equivalent egress restrictions when it resolves destinations. Rendering disables page scripts and restricts external subresources. Only link mode loads public resources. Avoid submitting confidential URLs, as the destination sees a request from your server. Treat downloaded HTML and archives as untrusted. JWT decoding does not authenticate signatures. MD5 and SHA-1 are for legacy checksums.

The queue and tokens live in one process. Use one replica with one private temporary root. Restarts discard jobs. Public installations should terminate HTTPS, disable SSE buffering, set the reverse proxy body limit above the app limit, and allow long-running connections. The application rate-limits new jobs by peer IP. Use a trusted gateway to enforce per-user quotas behind a proxy. Use an egress firewall to block private networks and metadata services, keep the image patched and isolate the service from sensitive files and secrets. Native programs run as an unprivileged user in the same container. A worker process and private directory do not provide a per-tenant sandbox. For hostile public workloads, add per-job OS isolation and resource accounting. Chromium uses Playwright's container launch settings with page JavaScript disabled. Do not run it in a privileged container.

## Hosting

Build from the monorepo root, including both folders.

```sh
docker build -f backend/Dockerfile -t titanium .
docker run --rm --read-only --tmpfs /tmp:rw,nosuid,nodev,size=2g,mode=1777 -p 8080:8080 titanium
```

- **Railway**. Select the repository root and set RAILWAY_DOCKERFILE_PATH to backend/Dockerfile. Enable the generated domain and use /api/health.
- **Render**. Create a Docker web service with root context, Dockerfile path ./backend/Dockerfile and health endpoint /api/health. The service reads the platform PORT.
- **Fly.io**. Run `fly launch --no-deploy --dockerfile backend/Dockerfile` from the root. Set the internal port to 8080, select one machine with sufficient RAM and run `fly deploy --dockerfile backend/Dockerfile`.

Keep /tmp writable. Hosting providers may impose upload, memory or response time limits or require a paid instance. Static-only hosts cannot run this edition. Platform deployment is separate from building the source archive.

## Testing

With the service running and Node 24 installed, run the following from the repository root.

```sh
node tests/integration.mjs
npm ci --prefix frontend
cd frontend
npx playwright install chromium
cd ..
node tests/browser.mjs
```

Set TITANIUM_URL to the service origin for a non-default port. Optionally set TEST_PUBLIC_URL to a reachable public HTML page to exercise URL fetching, PDF and screenshot production. Set TEST_EXPIRY=1 only on a test instance configured for a retention period of 30 seconds or less. Set CHROMIUM_PATH for a local browser override. The included document, slide and silent black video fixtures contain no user files.

For development, install both dependency sets with `npm ci --prefix backend` and `npm ci --prefix frontend`. Run `npm run build --prefix backend && npm start --prefix backend` and separately `npm run dev --prefix frontend`. The Vite development server proxies /api to port 8080. The host backend requires the Linux programs listed in the Dockerfile.

## Conversion boundaries

Office pagination depends on installed fonts and LibreOffice compatibility. There is no OCR, password removal or guarantee of pixel-identical Office rendering. JavaScript-only pages, authenticated sites and sites blocking automated clients can render incompletely. XLSX table conversion uses one sheet and passes through CSV. Spreadsheet formatting and types, XML mixed-content order, subtitle styles and metadata may be lost. Geospatial conversion supports point, line and outer polygon geometry with names and optional elevation. CSV needs lat and lon columns. GPX exports polygons as tracks. OBJ and STL conversion fan-triangulates surfaces and omits textures and materials.
