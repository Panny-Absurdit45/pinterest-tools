// Minimal PDF: one JPEG per page, page proportioned to the image.
function buildPdf(pages) {
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let size = 0;
  const push = (chunk) => {
    const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
    parts.push(bytes);
    size += bytes.length;
  };
  const obj = (n, ...chunks) => {
    offsets[n] = size;
    push(`${n} 0 obj\n`);
    chunks.forEach(push);
    push('\nendobj\n');
  };

  push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);

  pages.forEach(({ jpeg, width, height }, i) => {
    const page = 3 + i * 3;
    const h = 842;
    const w = Math.round((h * width) / height);
    const draw = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
    obj(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${page + 1} 0 R /Resources << /XObject << /I ${page + 2} 0 R >> >> >>`);
    obj(page + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    obj(page + 2,
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
      jpeg,
      '\nendstream');
  });

  const xref = size;
  push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let n = 1; n < offsets.length; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

async function toPage(canvas) {
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
}

async function imagePage(blob) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 2000 / bitmap.height);
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return toPage(canvas);
}

function titlePage(text) {
  const canvas = new OffscreenCanvas(827, 1169);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 827, 1169);
  ctx.fillStyle = '#111';
  ctx.font = 'bold 48px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (ctx.measureText(next).width > 700 && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  lines.forEach((line, i) => ctx.fillText(line, 413, 560 + (i - (lines.length - 1) / 2) * 60, 750));
  return toPage(canvas);
}
