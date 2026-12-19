# PDF Studio release checks

The packaged project requires no test runner. These checks can be repeated with a static server, a current browser and disposable documents. Use non-confidential sample data.

## Checks performed on this release

- A Chromium browser exercised the 31 document modules with sample files. The tests created PDFs, Office files, JPG archives and text results. Separate readers opened the PDF, DOCX, XLSX, PPTX and ZIP outputs.
- An independent PDF reader identified the protected sample as Standard V5 R6, AES-256. It rejected a wrong password. The unlocked output opened without a password and retained the original text.
- A three-page image-based archival export passed veraPDF 1.30.4 under profile 2b. This result applies to that sample. Check other deliverables separately.
- The repair test removed the cross-reference table and trailer from a sample PDF. The fallback recovered all three pages. A redacted copy had no extractable text, and a pixel inside the marked phrase was black.
- An English scan and a Malayalam scan produced searchable PDF text. A local English-to-Spanish run returned translated text. Model files were checked against their distribution SHA-256 digests.
- The viewer tests included a signed and dated page, a rotated page, cropped page boxes, form values, new fields, flattening, repeated page numbers in a custom order and a saved workflow. Offline Word import rendered the same sample page images as the online run.
- Browser tests used project subpaths, desktop widths and simulated 320px and 360px widths. At 320px a simulated touch cancellation discarded the unfinished selection. A subsequent touch redaction exported correctly.
- A fresh app cached OCR on first use, then repeated it offline after reloading. With full offline preparation, the browser ran OCR, translation, encryption, Word import, editing, page organization and compression while disconnected.
- A simulated missing core asset rejected an update. A subsequent missing optional asset allowed activation. Unrelated cache names survived. A Range request reached the server, a cache miss returned 503 offline and a query-string asset hit returned 200.
- In a monitored subfolder test, app requests used the local static origin and GET only. Browser-native generative AI, optional language packs, installed app behavior on physical phones and live GitHub Pages hosting were outside these tests.

## Repeatable browser checks

1. Open the app over HTTPS or localhost. Confirm the manifest and active service worker in the browser’s Application panel. The registration scope must end at the app directory.
2. Check the Network panel while processing a disposable file. There should be no upload, document name in a request URL, analytics endpoint or external CDN. Disable browser extensions for a clean test.
3. Select English OCR, run a scan, export it and search the output for a visible phrase. Reload offline, reselect the original and repeat. For another language, cache that language first.
4. Reconnect, run **About → Prepare offline files** and wait for success. Disable the network and navigate between all five tabs. The app should continue working after refresh. Network-first requests may show disconnected attempts before the worker returns cached files.
5. On a narrow screen, swipe the top navigation sideways. Check that labels remain on one line and that the page itself has no horizontal overflow. Zoom in the preview and toggle the hand to pan. Cancel a gesture, then draw and undo a mark.
6. Save a two-step workflow, reload, select the saved recipe and supply another file. Verify that passwords and input files are absent from local storage. Recheck the output before sharing it.
7. Try a deliberately wrong password. Confirm that no unlocked output is produced. On a redaction test, inspect every page visually and verify the source text and attachments are absent.
8. Check the archive by extracting it into an empty directory and serving its project folder. Verify the case of every asset path. When deploying from a Windows checkout, keep `.gitattributes` so translation and font binaries retain their exact bytes.

## Malayalam update

The local model was exercised in Chromium with the browser Translator API disabled. A synthetic 33-page English estimate was translated online and again after an offline reload. The test checked the last page, sample numerical cells and totals across all pages. A separate Malayalam sentence was translated back to English. This is a functional test, not a guarantee of terminology or numerical accuracy.


## Combined release

The Edit PDF and Preview updates are included. The preview tests covered file reordering, separate rotation of duplicate pages, deletion, undo, multiple-document output, ZIP splitting, touch input, cancelled drags, mobile widths of 320 and 360 pixels and cached offline operations. Export checks used a separate PDF reader to compare page content and rotation. Test the published site on the intended device, especially for large inputs.
