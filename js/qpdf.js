import { bytes, pdfResult, url } from './core.js';
export async function rewrite(job, mode, suffix) {
  const input = await bytes(job.file);
  job.report('Running qpdf on this device…', 0.24);
  return new Promise((resolve, reject) => {
    const worker = new Worker(url('js/qpdf-worker.js'));
    const cancel = () => finish(new DOMException('Cancelled', 'AbortError'));
    const timeout = setTimeout(
      () => finish(new Error('PDF processing timed out. Try a smaller document.')),
      120000
    );
    function finish(error, out) {
      clearTimeout(timeout);
      worker.terminate();
      job.signal?.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve(out);
    }
    worker.onerror = () =>
      finish(new Error('Cannot load qpdf. Prepare the offline files and try again.'));
    worker.onmessage = ({ data }) =>
      data.error
        ? finish(new Error(data.error))
        : finish(
            null,
            pdfResult(job.file, suffix, data.bytes, {
              message: data.warning ? 'qpdf recovered the file with warnings. Review every page.' : '',
            })
          );
    job.signal?.addEventListener('abort', cancel, { once: true });
    worker.postMessage({ mode, input, password: job.options.password || '' }, [input.buffer]);
  });
}
