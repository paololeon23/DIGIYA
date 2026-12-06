/** PNG sólido mínimo (RGB) para iconos de Apple Wallet */
function crcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
}
const CRC = crcTable();

function crc32(buf: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array) {
  const typeBuf = new TextEncoder().encode(type);
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, data.length);
  const body = new Uint8Array(4 + data.length);
  body.set(typeBuf, 0);
  body.set(data, 4);
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32(body));
  const out = new Uint8Array(8 + data.length + 4);
  out.set(len, 0);
  out.set(body, 4);
  out.set(crc, 8 + data.length);
  return out;
}

/** Crea PNG opaco del color café DIGIYA (Perú) */
export function solidPng(width: number, height: number, rgb: [number, number, number] = [59, 36, 22]) {
  const [r, g, b] = rgb;
  const rowSize = 1 + width * 3;
  const raw = new Uint8Array(rowSize * height);
  for (let y = 0; y < height; y++) {
    const row = y * rowSize;
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const i = row + 1 + x * 3;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
    }
  }

  // Sin compresión real: usamos zlib stored via DynamicDeflate-like single blocks — PNG needs zlib.
  // Usamos método 0 no válido… mejor: deflate mínimo con "uncompressed" zlib blocks.
  const zlib = zlibStore(raw);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', zlib), chunk('IEND', new Uint8Array())];
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return Buffer.from(out);
}

/** zlib con bloques sin comprimir (válido para PNG) */
function zlibStore(data: Uint8Array) {
  const blocks: Uint8Array[] = [];
  let offset = 0;
  while (offset < data.length) {
    const size = Math.min(65535, data.length - offset);
    const last = offset + size >= data.length;
    const block = new Uint8Array(5 + size);
    block[0] = last ? 1 : 0;
    block[1] = size & 0xff;
    block[2] = (size >> 8) & 0xff;
    block[3] = ~size & 0xff;
    block[4] = (~size >> 8) & 0xff;
    block.set(data.subarray(offset, offset + size), 5);
    blocks.push(block);
    offset += size;
  }
  const adler = adler32(data);
  let len = 2;
  for (const b of blocks) len += b.length;
  len += 4;
  const out = new Uint8Array(len);
  out[0] = 0x78;
  out[1] = 0x01;
  let o = 2;
  for (const b of blocks) {
    out.set(b, o);
    o += b.length;
  }
  out[o] = (adler >>> 24) & 0xff;
  out[o + 1] = (adler >>> 16) & 0xff;
  out[o + 2] = (adler >>> 8) & 0xff;
  out[o + 3] = adler & 0xff;
  return out;
}

function adler32(data: Uint8Array) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}
