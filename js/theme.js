// Apply preferences before first paint, even offline or in a project subfolder.
try {
  for (const key of ['theme', 'accent']) {
    const value = JSON.parse(
      localStorage.getItem('pdfstudio.' + new URL('.', location.href).pathname + '.' + key)
    );
    if (value) document.documentElement.dataset[key] = value;
  }
} catch {
  /* Storage may be unavailable in a private window. */
}
