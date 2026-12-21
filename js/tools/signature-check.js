import { openPdf, bytes, textResult, requireThat } from '../core.js';
export const note =
  'Checks detached CMS signatures over the indicated byte ranges. Does not establish signer identity, trusted roots, timestamps, revocation or permission to change a document. A picture of a signature has no cryptographic signature.';
export async function run(job) {
  const doc = await openPdf(job.file),
    raw = await bytes(job.file);
  const lines = [note, ''];
  const { PDFName, PDFDict, PDFHexString } = PDFLib;
  let count = 0;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    const get = (k) => obj.lookup(PDFName.of(k));
    if (!get('ByteRange') && !['/Sig', '/DocTimeStamp'].includes(String(get('Type')))) continue;
    job.report('Checking signature ' + ++count, 0.5);
    lines.push('Signature ' + count);
    try {
      requireThat(
        ['/adbe.pkcs7.detached', '/ETSI.CAdES.detached'].includes(String(get('SubFilter'))),
        'Unsupported signature type.'
      );
      const range = get('ByteRange').asArray().map(Number),
        [a, b, c, d] = range;
      requireThat(
        range.length === 4 &&
          range.every(Number.isSafeInteger) &&
          a === 0 &&
          b > 0 &&
          b < c &&
          d > 0 &&
          c + d <= raw.length,
        'Invalid byte ranges.'
      );
      const value = get('Contents');
      const gap = new TextDecoder('ascii').decode(raw.subarray(b, c)).replace(/\s/g, '');
      requireThat(
        value instanceof PDFHexString &&
          /^<[a-f\d]+>$/i.test(gap) &&
          gap.toLowerCase() === String(value).toLowerCase(),
        'Signature gap mismatch.'
      );
      const data = new Uint8Array(b + d);
      data.set(raw.subarray(0, b));
      data.set(raw.subarray(c, c + d), b);
      const { verify } = await import('../../lib/cms/verify.js');
      const r = await verify(data.buffer, value.asBytes());
      lines.push(
        r.valid ? 'CMS signature matches the signed bytes.' : 'Signature mismatch.',
        c + d === raw.length
          ? 'Covers the current file except signature contents.'
          : 'Later bytes are outside this signature.',
        'Certificate name (untrusted): ' + String(r.name).replace(/[\r\n]/g, ' ')
      );
    } catch (e) {
      lines.push('Not verified · ' + e.message);
    }
    lines.push('');
  }
  if (!count) lines.push('No signature dictionaries detected.');
  return textResult(job.file, 'signature-report', lines.join('\n'));
}
