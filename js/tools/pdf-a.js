import { flatten, savePdf, url, requireThat } from '../core.js';
import { choose } from '../fields.js';
export const fields = [
  choose('dpi', 'Page resolution', { 144: '144 dpi', 192: '192 dpi', 220: '220 dpi' }),
];
export const note =
  'Targets PDF/A-2b with image pages, embedded sRGB and XMP. Text selection, interactive fields and links are lost. Validate regulated copies independently.';
export async function run(job) {
  const pdf = await flatten(job, { quality: 0.96, scale: +job.options.dpi / 72 });
  const { PDFName, PDFHexString, PDFString } = PDFLib;
  const ctx = pdf.context;
  const response = await fetch(url('lib/sRGB.icc'));
  requireThat(response.ok, 'The sRGB profile is missing.');
  const profile = ctx.register(
    ctx.flateStream(new Uint8Array(await response.arrayBuffer()), { N: 3 })
  );
  const name = PDFString.of('sRGB IEC61966-2.1');
  const intent = ctx.register(
    ctx.obj({
      Type: 'OutputIntent',
      S: 'GTS_PDFA1',
      OutputConditionIdentifier: name,
      Info: name,
      DestOutputProfile: profile,
    })
  );
  pdf.catalog.set(PDFName.of('OutputIntents'), ctx.obj([intent]));
  const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="2" pdfaid:conformance="B"/>
</rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
  const metadata = ctx.register(
    ctx.stream(new TextEncoder().encode(xmp), { Type: 'Metadata', Subtype: 'XML' })
  );
  pdf.catalog.set(PDFName.of('Metadata'), metadata);
  delete ctx.trailerInfo.Info;
  const id = PDFHexString.of(
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, '0')
    ).join('')
  );
  ctx.trailerInfo.ID = ctx.obj([id, id]);
  return savePdf(job.file, 'pdf-a-2b', pdf);
}
