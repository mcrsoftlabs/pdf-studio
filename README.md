# PDF Studio

A build-free PDF workspace for modern browsers. The app has 31 document tools, a Studio viewer and a local workflow editor. All runtime libraries, fonts, English and Malayalam OCR data and bidirectional English–Malayalam and English–Spanish translation models are included.

## Run in VS Code

1. Open this folder, the one containing `index.html` and `.nojekyll`.
2. Open **Terminal → New Terminal** and start a static server from this folder. On Windows with Python installed, run `py -m http.server 8000 --bind 127.0.0.1`. On macOS or Linux, use `python3 -m http.server 8000 --bind 127.0.0.1`.
3. Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/). A VS Code static preview server on localhost also works. Double-clicking the HTML file bypasses the web origin required by modules and service workers.

The server only serves static files. There are no npm dependencies to install, build commands, backend endpoints, API keys or database setup steps. Use a current browser with JavaScript, canvas, WebAssembly, ES modules and web workers enabled.

## Publish on GitHub Pages

### Update your existing repository

This full package includes the offline translation models, PDF text editor, new page previews and all previously bundled tools. The two earlier patch ZIPs are already applied.

1. Keep the old project backup in its own folder. Open the working repository in VS Code. Run `git status --short --branch`, `git rev-parse --show-toplevel` and `git remote get-url origin` to verify the folder, branch and remote. If the Git metadata is missing, clone the existing repository into a fresh folder and open that clone.
2. Check the publishing branch and folder under **Settings → Pages**. For a site served from the repository root, copy the contents of this `pdf-studio` directory into the working repository. For a site served from `/docs`, copy those contents into `docs`. Include `.nojekyll` and `.gitattributes`. Keep existing Git metadata, custom domains, workflow files and other unrelated content. Preserve copies of any local edits you want to keep before replacing same-name files.
3. Open a local preview and check the app. In VS Code Source Control, review the changes. Stage only the intended site files. Check that the libraries, fonts, models and icons are included and that no personal documents are staged.
4. Commit and push to the existing publishing branch. When the site uses GitHub Actions, keep the existing deployment workflow and put the app in its expected source directory. Wait for GitHub Pages to finish publishing before refreshing the deployed site.

### Set up a new Pages site

Use this section only for a new repository.

1. Check that `index.html`, `.nojekyll`, `js/`, `lib/` and the other project files are at the root of `main`. Keep file names and case unchanged.
2. Open **Settings → Pages → Build and deployment**. Choose **Deploy from a branch**, select **main** and **/(root)**, then **Save**.
3. Open the published HTTPS address, normally `https://YOUR-USERNAME.github.io/pdf-studio/`. Use the trailing slash. If you use a different project path, the app’s start URL, script URLs and worker scope follow that folder automatically.

Keep real documents, passwords and private test files out of the repository. The manifest uses the stable identifier `/pdf-studio/`. Assign another unique identifier before the first deployment if you plan to install multiple copies on one origin.

[GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Manifest identifier reference](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/id)

## Offline use and installation

- Visit once online over HTTPS or localhost. Wait for **Offline shell ready** in the footer.
- Open **About → Prepare offline files** to cache every bundled tool and model, about 116 MiB. Wait for the success message before disconnecting. You can also let tools cache on first use. For example, running English OCR caches the selected engine and English data. Malayalam data is fetched when selected.
- Use your browser’s **Install app** or **Add to Home Screen** command. Installation is optional. Keep the same origin, port and path to reuse cached assets. Test by disconnecting and reloading the app.
- Browser storage can be cleared or evicted. Reconnect and prepare the offline files again after updates or storage cleanup. Browser-provided AI models are managed separately.

## Everyday use

- Select **Open PDF** to preview a document, or choose a tool first. Use the folder button or drop supported files on the page. Two or more PDFs dropped on the home screen open Merge PDF. Press `/` to search tools. Star frequently used tools to find them under Favorites.
- Use the arrows to change pages. Type a page number to jump. The percentage resets zoom to fit width. While marking a document, tap the hand to scroll a zoomed page, then tap again to resume drawing.
- Use **Select all** to include every page in Split and Rotate. The **Pages** button in the Studio viewer opens a thumbnail grid. `1, 3-5, 8` selects five pages. Organize accepts repeats and reversed ranges such as `4-2, 1, 1`. Split can extract one PDF, create individual PDFs or put comma-separated groups into a ZIP.
- **Download** writes a copy. **Use in Studio** makes an exported PDF the next working file. Export marks before switching tools or reloading. Documents and unfinished changes exist only in memory. **About → Clear working files** removes the current selection.
- The appearance button controls light, dark or system mode and accent color. On narrow phones, swipe the navigation or category strip sideways.

## Tool behavior

| Area | Supported work and limits |
| --- | --- |
| Organize | Merge, split, rotate and arrange pages. Page copying can omit document-level outlines, form structures, signatures and other catalog features. Flatten important form values before copying pages. |
| Optimize | Lossless compression uses qpdf and keeps the input if the result grows. Image compression rebuilds pages and removes selectable text, links and fields. Repair tries qpdf, then object recovery, with optional image recovery. Missing content cannot always be restored. Page numbers support custom start, position, color and format. |
| PDF/A | The image-based PDF/A-2b export includes an sRGB output intent, XMP identification and a document ID. It removes interactive features and searchable text. Validate each archival deliverable independently, for example with [veraPDF](https://verapdf.org/). |
| To PDF | DOCX uses Mammoth. XLSX, XLS and CSV use SheetJS. PPTX reads slide XML and embedded pictures. HTML imports structural text, lists, tables and embedded raster images. These produce page images. Complex layouts, macros, external resources, presentation masters, charts, fonts and animations may change or be omitted. Password-protected Office files and legacy DOC or PPT are unsupported. |
| Images and scans | Combine JPEG, PNG or WebP images. Scan to PDF can request a phone camera through the file picker. Choose color, grayscale or thresholded black and white. Camera availability depends on the device. |
| From PDF | DOCX and Markdown are text-based. XLSX uses estimated cell gaps. PPTX contains image slides. Multiple JPGs are delivered in a ZIP. Run OCR on image-only PDFs before extracting text. |
| Edit | Select supported words to remove or replace them. Resize labels and shapes or add highlights. Whiteout only covers content. Scanned pixels and some grouped text cannot be edited as words. New Malayalam labels use an image to preserve shaping. Sign creates a visual signature and optional date stamp without a cryptographic certificate. Watermark supports angle, color and opacity. Crop only changes the visible box. |
| Forms | Fill supported AcroForm text fields, checkboxes, radio groups and single-choice lists. Create text fields and checkboxes by dragging. Flatten to make fixed content. XFA and signature fields are excluded. Standard form appearances can be limited to Latin characters. |
| Security | Protect uses qpdf in WebAssembly for AES-256 with a fresh random owner password. Store your open password safely. Unlock requires a valid password for a protected file. Redact overwrites selected pixels and creates a new image-only PDF without original document objects. Cover sensitive areas completely, then review the downloaded file. |
| OCR | English, Malayalam or both. Export recognized text or a searchable copy of selected pages with an invisible text layer. OCR is approximate. Scans, mixed scripts, small type and unusual layouts require review. |
| Compare | Compare two PDFs by page index. The report highlights changed pixels and identifies text or size changes. Inserted pages shift the comparison. |
| Intelligence | English ↔ Malayalam and English ↔ Spanish translation uses local Bergamot models. Additional pairs use a supported on-device Translator API. Summaries default to local sentence ranking. **AI settings** can enable a browser Summarizer model with a local fallback. Browser-managed models may require a separate download. Text results are available as UTF-8 files. |

## Workflows

Add, expand, reorder or remove steps and save the workflow under a name. Select a saved recipe and choose a PDF to rerun it. Each output becomes the next input in memory. The default example adds a watermark and page numbers.

Supported steps are Rotate, Organize, Repair, Compress, Watermark, Page numbers, OCR, PDF/A and Protect. OCR returns a searchable PDF in this mode. Keep Protect last. Apply PDF/A last when archival compliance is needed and leave that copy unencrypted. Page drawing, multiple inputs and non-PDF results stay in the interactive tools.

## Privacy and resource limits

- Processing uses this tab and its local workers. The app has no document-upload route, external analytics or cloud inference client. Requests for static code and model files can reveal the site visit and tool use to the host. A browser may fetch its own optional AI models.
- Local storage holds only interface preferences, favorite tool IDs and saved workflow settings, including any saved watermark text. Passwords and input documents are excluded. Downloads remain on disk. Avoid including confidential details in workflow names and settings.
- Keys begin with `pdfstudio.` plus the app path. The cache prefix includes the encoded worker scope. This prevents accidental key and cache collisions. Other scripts with the same origin can access origin storage. Use a dedicated trusted origin for confidential work.
- Device guards cap input size at 70 MiB on mobile or memory-constrained devices and 260 MiB on larger desktops. Output rendering uses up to 3.2 or 9 megapixels per canvas, respectively. Actual DPI can be lower than requested. Large image-based jobs are limited to 350 or 1,600 pages. Memory usage also depends on decoded images, fonts, pages and browser limits. Split demanding tasks into smaller ranges.
- Keep originals. Editing may invalidate existing digital signatures. Review conversions, form appearances and redaction coverage before distribution.

## Project map

| Path | Responsibility |
| --- | --- |
| `index.html`, `css/app.css`, `js/theme.js` | App shell, responsive navigation, layout and theme initialization |
| `js/app.js`, `js/catalog.js`, `js/ui.js` | Routing, preferences, tool discovery, file selection and results |
| `js/core.js`, `js/stage.js` | PDF bytes, safe range parsing, memory limits, rendering, page transforms and pointer events |
| `js/studio.js`, `js/fields.js`, `js/workflows.js` | Workspace, settings and local recipe execution |
| `js/tools/` | One ES module per tool, with a custom workspace or a processing function. |
| `js/pages/`, `css/previews.css` | Merge, Split, Rotate, Organize and the Studio page picker |
| `js/editor/`, `css/editor.css`, `lib/pdfium/` | Local PDF editor and PDFium worker. See `lib/pdfium/LICENSES.txt`. |
| `js/ai.js`, `js/text.js`, `js/ink.js`, `js/print.js`, `js/pictures.js` | On-device AI adapter, text extraction and shared conversion helpers |
| `js/qpdf.js`, `js/qpdf-worker.js` | Disposable qpdf worker and in-memory filesystem |
| `manifest.webmanifest`, `sw.js`, `offline-assets.js` | Install metadata, cache policy and complete static offline inventory |
| `lib/`, `icons/`, `fonts/` | Local runtime assets and notices. See `lib/LICENSES.txt`. PDF.js uses browser ES modules with .js extensions. Tesseract LSTM WASM binaries are embedded in the .wasm.js distributions. |

## Releasing an update

1. Increment `VERSION` in `sw.js` on every release. Refresh the relative file list in `offline-assets.js` if assets move or new files are added. Add new startup dependencies to `CORE` and any new cards to `js/catalog.js`. Keep the worker, bootstrap and file inventory together in one commit.
2. The worker requires every core response to succeed before activation. Optional downloads are independent. Other libraries, character maps and tools are fetched on demand. Static asset requests use cache-first lookup. Navigations and source use network-first lookup with a five-second timeout. Out-of-scope, cross-origin, Range and non-GET requests bypass the worker.
3. A successful update activates immediately and claims clients. Only older caches for the same app scope are removed. Finish active work, reload and prepare the offline files again. Use the checks in `TESTING.md` before publishing a new version.

## Malayalam translation update

Replace the old project files, including the model registry, worker and offline inventory. Reload the page after the new worker activates. In Translate PDF, English → Malayalam is the default. Malayalam → English is also included. No browser translation API is required for either direction. For a scan, run OCR first and use the searchable copy in Studio.

Translations are UTF-8 text with page labels and tab-separated detected cells. A short glossary helps with estimate headings. Numeric cells are copied directly. If numbers in a translated segment differ from the source, the original segment is shown for review. Verify readings against the document before official use. The original PDF layout is not recreated.
