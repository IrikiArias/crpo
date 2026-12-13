// ホーム画面用のアイコン（PNG）を作る。npm run icons で public/icons に書き出す。
// 16×16 のドット絵（草つきの土とつるはし）を整数倍に拡大する。色はパレットの色だけを使う。
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const C = {
  '.': '#8fd0ee', // sky
  o: '#1b1626', // outline
  g: '#93cf4c', // grassLight
  G: '#56a03a', // grassMid
  k: '#2f6a2c', // grassDark
  d: '#b07543', // dirtLight
  D: '#83512f', // dirtMid
  x: '#5a3422', // dirtDark
  w: '#b98a52', // woodLight
  W: '#7f5a35', // woodMid
  y: '#523720', // woodDark
};

const ART = [
  '................',
  '..........ooo...',
  '.........owwwo..',
  '........oooWWwo.',
  '.......oyo.oWWo.',
  '......oyo...oWo.',
  '.....oyo.....o..',
  'oooooyooooooooo.',
  'ogggggggggggggo.',
  'oGgGGGgGGGgGGGo.',
  'okGkGkkGkGkkGko.',
  'oDkDDxDDDkDDdDo.',
  'oDDdDDDxDDDDDDo.',
  'oxDDDDdDDDxDdDo.',
  'oDDxDDDDDdDDDxo.',
  'oooooooooooooooo',
];

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size) {
  const scale = size / 16;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const ch = ART[Math.floor(y / scale)][Math.floor(x / scale)];
      const [r, g, b] = rgb(C[ch]);
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icons', { recursive: true });
for (const size of [192, 512]) writeFileSync(`public/icons/icon-${size}.png`, png(size));
console.log('public/icons にアイコンを書き出しました');
