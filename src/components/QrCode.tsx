import qrcode from 'qrcode-generator';

/** Black on white with a clear border, so cameras can read it on the app's dark background. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const qr = qrcode(0, 'Q');
  qr.addData(text, /^[0-9A-Z $%*+\-./:]+$/.test(text) ? 'Alphanumeric' : 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const border = 4;
  let path = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x + border} ${y + border}h1v1h-1z`;
  const size = n + border * 2;
  return (
    <svg class="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shape-rendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
