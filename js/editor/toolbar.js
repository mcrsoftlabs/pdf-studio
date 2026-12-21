import { esc, sizeOf } from '../core.js';
import { icon } from '../icons.js';

const drawing = {
  paste:
    '<rect x="5" y="4" width="14" height="17" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1" fill="currentColor"/><path d="M9 11h6M9 15h5"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="10" ry="7.5"/>',
  line: '<path d="M4 20 20 4"/>',
  whiteout: '<path d="M10 20H6l-4-4L15 3l7 7-10 10H9m-2-9 7 7M11 20h11"/>',
};
function glyph(key) {
  return drawing[key]
    ? `<svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round">${drawing[key]}</svg>`
    : icon(key, 17);
}
const btn = (id, key, text, title = text, cls = '') =>
  `<button type="button" data-act="${id}" class="${cls}" title="${title}" aria-label="${title}">${glyph(key)}${text ? `<span>${text}</span>` : ''}</button>`;
const modes = [
  ['pan', 'hand', 'View'],
  ['original', 'text-cursor-input', 'Edit Text'],
  ['photos', 'image', 'PDF Images'],
  ['select', 'mouse-pointer-2', 'Select / Move'],
  ['text', 'type', 'Add Text'],
  ['ellipse', 'ellipse', 'Ellipse'],
  ['rectangle', 'rectangle-horizontal', 'Rectangle'],
  ['line', 'line', 'Line'],
  ['arrow', 'arrow-up-right', 'Arrow'],
  ['whiteout', 'whiteout', 'Whiteout'],
  ['highlight', 'highlighter', 'Highlight'],
];
const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
export function markup(file) {
  return `<section class="ed" data-editor-version="${globalThis.PDFSTUDIO_VERSION}" aria-label="Edit PDF">
  <div class="ed-head">
    <div class="ed-doc">${icon('file-text', 20)}<div><strong title="${esc(file.name)}">${esc(file.name)}</strong><small id="ed-state">${sizeOf(file.size)}</small></div></div>
    <div class="ed-actions">
      ${btn('undo', 'undo-2', 'Undo', 'Undo (Ctrl+Z)')}
      ${btn('redo', 'redo-2', 'Redo', 'Redo (Ctrl+Y)')}
      ${btn('delete', 'trash-2', 'Delete Selected', 'Delete Selected', 'ed-delete')}
      ${btn('save', 'download', 'Save As PDF', 'Save As PDF', 'primary')}
    </div>
  </div>
  <div class="ed-quick ed-strip" role="group" aria-label="Quick actions">
    ${btn('find', 'search', 'Find &amp; Replace', 'Find and replace (Ctrl+F)')}
    ${btn('insert', 'image', 'Insert image')}
    ${btn('adjust', 'image', 'Edit image')}
    ${btn('swap', 'replace', 'Replace image')}
    ${btn('cycle', 'image', 'Next image')}
    ${btn('layers', 'files', 'Layers')}
    ${btn('grid', 'layout-grid', 'Grid & rulers')}
    ${btn('paragraph', 'edit', 'Paragraph')}
    ${btn('front', 'arrow-up', 'To front')}
    ${btn('back', 'arrow-down', 'To back')}
    ${btn('copy', 'copy', 'Copy', 'Copy selection (Ctrl+C)')}
    ${btn('paste', 'paste', 'Paste', 'Paste object (Ctrl+V)')}
    <span id="ed-font-info"></span>
  </div>
  <div class="ed-tools ed-strip" role="group" aria-label="Editing tools">
    ${modes.map(([mode, key, label]) => `<button type="button" data-mode="${mode}" aria-pressed="${mode === 'pan'}">${glyph(key)}${label}</button>`).join('')}
    <i></i>
    <label class="ed-snap"><input type="checkbox" id="ed-guides" checked>Snap guides</label>
  </div>
  <div id="ed-search" hidden>
    <div class="ed-find-row">
      <input type="search" id="ed-query" maxlength="240" aria-label="Find text" placeholder="Find text">
      ${btn('find-prev', 'chevron-left', '', 'Previous match')}
      ${btn('find-next', 'chevron-right', '', 'Next match')}
      ${btn('find-close', 'x', '', 'Close search')}
    </div>
    <div class="ed-find-row">
      <input type="text" id="ed-replacement" maxlength="500" aria-label="Replace with" placeholder="Replace with">
      <button data-act="replace-one">Replace</button><button data-act="replace-all">Replace all</button>
    </div>
    <div class="ed-find-options"><label><input type="checkbox" id="ed-case">Match case</label>
    <label><input type="checkbox" id="ed-whole">Whole words</label>
    <label><input type="checkbox" id="ed-current">This page only</label>
    <span id="ed-hit" role="status">Press Enter or use the arrows to find text.</span></div>
  </div>
  <div class="ed-controls">
    <div class="ed-settings ed-strip" aria-label="Selection and appearance">
      <span id="ed-selection">Page preview</span>
      ${btn('change', 'square-pen', 'Edit selection')}
      <label><span>Color</span><input aria-label="Color" id="ed-color" type="color" value="#d31c2e"></label>
      <label><span>Width</span><input id="ed-width" type="number" min="0.5" max="32" step=".5" value="2" inputmode="decimal" aria-label="Stroke width in points"></label>
      <label>Size<input id="ed-size" type="number" min="4" max="240" step="1" value="14" inputmode="decimal" aria-label="Text size in points"></label>
      <label><input id="ed-fill" type="checkbox" checked>Transparent</label>
    </div>
    <div class="ed-nav ed-strip" role="group" aria-label="Page and zoom">
      ${btn('prev', 'chevron-left', '', 'Previous page')}
      <input id="ed-page" type="number" min="1" value="1" inputmode="numeric" aria-label="Page number">
      <span id="ed-total"></span>
      ${btn('next', 'chevron-right', '', 'Next page')}
      <i></i>
      ${btn('minus', 'zoom-out', '', 'Zoom out')}
      <button type="button" data-act="fit" title="Fit to width" aria-label="Fit to width">100%</button>
      ${btn('plus', 'zoom-in', '', 'Zoom in')}
    </div>
  </div>
  <div class="ed-help" role="status" id="ed-help" aria-live="polite">Opening the local editor…</div>
  <div class="ed-view" tabindex="0" aria-label="Page preview">
    <div class="ed-pad">
      <div class="ed-paper" hidden>
        <canvas class="ed-base" aria-hidden="true"></canvas>
        <canvas class="ed-layer" aria-label="Select PDF text and edit objects"></canvas>
        <div class="ed-frame" hidden>${handles.map((h) => `<span data-grip="${h}"></span>`).join('')}</div>
      </div>
    </div>
  </div>
  <div class="ed-footer">${icon('shield-check', 16)}<span>Local editing · Whiteout only covers content. For private information, use <a href="#tool/redact">Redact PDF</a>.</span></div>
  <dialog class="ed-popup" aria-labelledby="ed-title">
    <form>
      <h2 id="ed-title">Add text</h2>
      <p id="ed-source"></p>
      <textarea id="ed-content"  rows="4" aria-label="Text" maxlength="4000" required placeholder="Type here…"></textarea>
      <div class="ed-fields">
        <select aria-label="Font" id="ed-font">
          <optgroup label="Standard"><option value="Helvetica">Helvetica</option>
          <option value="Times">Times</option>
          <option value="Courier">Courier</option></optgroup>
          <optgroup label="Malayalam · മലയാളം">
            <option value="Anek Malayalam">Anek Malayalam</option>
            <option value="Meera">Meera</option>
            <option value="Manjari">Manjari</option>
            <option value="Noto Sans Malayalam">Noto Sans Malayalam</option>
            <option value="Noto Serif Malayalam">Noto Serif Malayalam</option>
          </optgroup>
          <optgroup label="Installed on device">
            <option value="Amasis MT">Amasis MT</option>
            <option value="Amasis MT Pro">Amasis MT Pro</option>
          </optgroup>
          <optgroup label="My fonts" id="ed-custom-fonts" hidden></optgroup>
        </select>
        <input type="number" min="4" max="240" step="any" value="14" id="ed-fontsize" required aria-label="Font size">
        <input type="color" id="ed-ink" aria-label="Text color">
      </div>
      <div class="ed-more-fonts">
        <button id="ed-browse-font" type="button">${icon('plus', 15)} Add font</button>
        <input type="file" id="ed-local-font" hidden accept=".ttf,.otf,.woff,.woff2" aria-label="Open a font file">
        <small>TTF, OTF, WOFF or WOFF2</small><button type="button" id="ed-keep" hidden>Save font on device</button>
      </div>
      <div class="ed-format">
        <label>Alignment<select id="ed-align"><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
        <label>Line spacing<input type="number" min="1" max="3" step=".05" id="ed-leading"></label>
        <label>Width (pt)<input type="number" min="10" step="any" id="ed-wrapwidth"></label>
      </div>
      <p id="ed-font-status" role="status"></p>
      <div class="ed-checks">
        <label><input type="checkbox" id="ed-italic">Italic</label>
        <label><input type="checkbox" id="ed-underline">Underline</label>
        <label><input type="checkbox" id="ed-wrap">Auto wrap</label>
        <label><input type="checkbox" id="ed-join">Join as paragraph</label>
        <label><input type="checkbox" id="ed-fit" checked>Fit original width</label>
        <label><input type="checkbox" id="ed-bold">Bold</label>
        <label><input type="checkbox" id="ed-transparent" checked>Transparent background</label>
        <label><input type="checkbox" id="ed-popup-alpha">Transparent popup</label>
      </div>
      <p id="ed-dialog-hint"></p>
      <div class="ed-dialog-actions"><button type="button" id="ed-expand" hidden>Format</button><button type="button" data-act="cancel">Cancel</button><button class="primary" type="submit">Apply text</button></div>
    </form>
  </dialog>
  <dialog id="ed-image" aria-labelledby="ed-image-title">
    <h2 id="ed-image-title">Insert image</h2>
    <div class="ed-checker"><canvas aria-label="Image preview"></canvas></div>
    <label><input type="checkbox" id="ed-remove-bg">Remove light background</label>
    <label id="ed-threshold-wrap">Paper threshold <output id="ed-level">228</output>
    <input id="ed-threshold" type="range" min="135" max="255" value="228"></label>
    <p>For signatures and seals on light paper. Lower the threshold to remove more background.</p>
    <div class="ed-dialog-actions"><button data-act="image-cancel">Cancel</button><button data-act="image-use" class="primary">Insert</button></div>
  </dialog>
</section>
<div id="result"></div>`;
}
