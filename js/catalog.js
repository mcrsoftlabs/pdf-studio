// Only small cards load at startup. Tool behavior and settings live in js/tools/.
const groups = {
  Organize: [
    ['merge', 'Merge PDF', 'Combine multiple PDFs into one file.', 'merge', 'blue'],
    ['split', 'Split PDF', 'Select pages to extract or split into files.', 'scissors', 'orange'],
    ['rotate', 'Rotate PDF', 'Turn pages in any direction.', 'rotate-cw', 'teal'],
    ['organize', 'Organize PDF', 'Arrange, add, rotate, or remove pages.', 'layout-grid', 'purple'],
  ],
  Optimize: [
    [
      'cleanup',
      'Remove Blank & Duplicate Pages',
      'Review blank pages and visual duplicates before removal.',
      'files',
      'teal',
    ],
    [
      'resize-a4',
      'Resize PDF to A4',
      'Fit each page on A4 with adjustable margins.',
      'crop',
      'blue',
    ],
    [
      'compress',
      'Compress PDF',
      'Reduce one PDF or a batch to a target size.',
      'minimize-2',
      'red',
    ],
    ['resize-image','Resize & Compress Image','Set image width, height and a target size in KB or MB.','image','teal'],
    ['pdf-a', 'PDF to PDF/A', 'Prepare a copy for long-term storage.', 'file-check-2', 'indigo'],
    ['repair', 'Repair PDF', 'Recover a damaged PDF file.', 'wrench', 'orange'],
    ['page-numbers', 'Page numbers', 'Add numbering to your pages.', 'hash', 'blue'],
  ],
  'Convert to PDF': [
    ['word-to-pdf', 'Word to PDF', 'Convert a DOCX document to PDF.', 'file-text', 'blue'],
    [
      'powerpoint-to-pdf',
      'PowerPoint to PDF',
      'Turn a PPTX presentation into pages.',
      'presentation',
      'orange',
    ],
    ['excel-to-pdf', 'Excel to PDF', 'Convert worksheets into PDF tables.', 'sheet', 'green'],
    ['jpg-to-pdf', 'Image to PDF', 'Combine JPG, PNG, or WebP images.', 'image', 'purple'],
    ['html-to-pdf', 'HTML to PDF', 'Capture the content of an HTML file.', 'code-xml', 'orange'],
    [
      'scan',
      'Scan to PDF',
      'Detect edges, straighten photos and reduce shadows.',
      'scan-line',
      'teal',
    ],
  ],
  'Convert from PDF': [
    ['pdf-to-word', 'PDF to Word', 'Export editable text to DOCX.', 'file-output', 'blue'],
    [
      'pdf-to-powerpoint',
      'PDF to PowerPoint',
      'Create a slide for each PDF page.',
      'presentation',
      'orange',
    ],
    ['pdf-to-excel', 'PDF to Excel', 'Extract rows of data to XLSX.', 'table-2', 'green'],
    [
      'pdf-to-jpg',
      'PDF to Image',
      'Save pages as high-quality JPG images.',
      'file-image',
      'purple',
    ],
    [
      'pdf-to-markdown',
      'PDF to Markdown',
      'Turn text and headings into Markdown.',
      'file-type',
      'indigo',
    ],
  ],
  Edit: [
    [
      'edit',
      'Edit PDF',
      'Edit or delete PDF text. Add shapes and whiteout.',
      'square-pen',
      'purple',
    ],
    [
      'sign',
      'Smart Signature & Seal',
      'Sign PDF, reuse seals and place dates on one or more pages.',
      'signature',
      'blue',
    ],
    ['watermark', 'Watermark', 'Stamp pages with custom text.', 'stamp', 'teal'],
    ['crop', 'Crop PDF', 'Trim the visible page area.', 'crop', 'orange'],
    ['forms', 'PDF Forms', 'Fill, create, or flatten form fields.', 'list-checks', 'indigo'],
  ],
  Security: [
    [
      'metadata',
      'PDF Metadata',
      'Review properties and permissions or update document information.',
      'file-text',
      'blue',
    ],
    [
      'signature-check',
      'Check PDF Signatures',
      'Check detached PDF signatures locally.',
      'shield-check',
      'green',
    ],
    [
      'flatten',
      'Flatten PDF',
      'Flatten fields or rebuild visible pages to remove hidden information.',
      'layers',
      'purple',
    ],
    ['unlock', 'Unlock PDF', 'Remove encryption with a password.', 'lock-keyhole-open', 'orange'],
    ['protect', 'Protect PDF', 'Encrypt a PDF with AES-256.', 'lock-keyhole', 'teal'],
    ['redact', 'Redact PDF', 'Permanently remove selected content.', 'rectangle-horizontal', 'red'],
  ],
  Office: [
    [
      'extract-images',
      'Extract Images',
      'Export separate page images as PNG files.',
      'image',
      'purple',
    ],
    [
      'batch',
      'Batch Conversion',
      'Convert multiple PDFs to Word, Excel, images or text.',
      'layers',
      'green',
    ],
    [
      'office',
      'Office Tools',
      'Letterheads, stamps, QR codes, barcodes, index, annexures and dispatch register.',
      'stamp',
      'purple',
    ],
    ['nup', 'N-up PDF', 'Place 2, 4, 6 or 9 pages on each sheet.', 'layout-grid', 'blue'],
    [
      'booklet',
      'Booklet Printing',
      'Arrange double-sided sheets for folding.',
      'book-open',
      'teal',
    ],
  ],
  Intelligence: [
    ['ocr', 'OCR PDF', 'Make searchable PDFs in English and Malayalam.', 'scan-text', 'blue'],
    ['compare', 'Compare PDF', 'Find visual and text differences.', 'columns-2', 'teal'],
    ['summarize', 'AI Summarizer', 'Read the key points of a document.', 'sparkles', 'purple'],
    ['translate', 'Translate PDF', 'Translate extracted text on device.', 'languages', 'indigo'],
  ],
};
export const categories = Object.keys(groups);
const types = {
  'resize-image': '.jpg,.jpeg,.png,.webp',
  'word-to-pdf': '.docx',
  'powerpoint-to-pdf': '.pptx',
  'excel-to-pdf': '.xlsx,.xls,.csv',
  'html-to-pdf': '.html,.htm',
  'jpg-to-pdf': '.jpg,.jpeg,.png,.webp',
  scan: '.jpg,.jpeg,.png,.webp',
};
export const tools = Object.entries(groups).flatMap(([category, list]) =>
  list.map(([id, name, description, symbol, tone]) => ({
    id,
    name,
    description,
    symbol,
    tone,
    category,
    accept: types[id] || '.pdf',
    multi: ['batch', 'compress', 'merge', 'organize', 'compare', 'jpg-to-pdf', 'scan'].includes(id),
  }))
);
export const byId = (id) => tools.find((tool) => tool.id === id);
// Prioritize the All tools view without changing category or menu order.
const first = [
  'compress',
  'organize',
  'merge',
  'split',
  'edit',
  'pdf-to-word',
  'pdf-to-excel',
  'pdf-to-jpg',
  'jpg-to-pdf',
  'resize-image',
];
export const allTools = [...first.map(byId), ...tools.filter((tool) => !first.includes(tool.id))];
export const workflowIds = [
  'rotate',
  'organize',
  'repair',
  'compress',
  'watermark',
  'page-numbers',
  'ocr',
  'pdf-a',
  'resize-a4',
  'nup',
  'booklet',
  'protect',
];
export function loadTool(id) {
  if (!byId(id)) throw new Error('Unknown tool.');
  return import('./tools/' + id + '.js');
}
