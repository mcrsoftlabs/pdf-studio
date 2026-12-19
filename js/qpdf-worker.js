// Disposable, classic worker. The Emscripten filesystem exists only in worker memory.
importScripts('../lib/qpdf.js');
self.onmessage = async ({ data: { mode, input, password } }) => {
  try {
    const engine = await Module({
      locateFile: (path) => new URL('../lib/' + path, self.location.href).href,
      print: () => {},
      printErr: () => {},
    });
    engine.FS.writeFile('input.pdf', input);
    let args;
    if (mode === 'protect') {
      const owner = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
        x.toString(16).padStart(2, '0')
      ).join('');
      args = ['--encrypt', password, owner, '256', '--', 'input.pdf', 'out.pdf'];
    } else if (mode === 'unlock')
      args = ['--password=' + password, '--decrypt', 'input.pdf', 'out.pdf'];
    else
      args = [
        '--object-streams=generate',
        '--stream-data=compress',
        '--recompress-flate',
        '--compression-level=9',
        'input.pdf',
        'out.pdf',
      ];
    const code = engine.callMain(args);
    if (code !== 0 && code !== 3) throw Error();
    const bytes = engine.FS.readFile('out.pdf');
    if (!bytes.length) throw Error();
    self.postMessage({ bytes, warning: code === 3 }, [bytes.buffer]);
  } catch {
    self.postMessage({
      error:
        mode === 'unlock'
          ? 'Wrong password or unsupported encryption.'
          : 'Cannot rewrite this PDF. Unlock it first if it is encrypted, or try image recovery.',
    });
  }
};
