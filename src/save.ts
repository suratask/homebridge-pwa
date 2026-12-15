/** Offers the share sheet on phones and tablets (which includes Save to Files), and downloads elsewhere. */
export async function saveFile(file: File) {
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { if ((e as Error).name !== 'AbortError') download(file); }
    return;
  }
  download(file);
}

export function download(file: File) {
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
