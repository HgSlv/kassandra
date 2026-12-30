import zlib from 'node:zlib';

export interface Png {
  readonly width: number;
  readonly height: number;
  pixel(x: number, y: number): [number, number, number];
}

const SIGNATURE_BYTES = 8;
const CHANNELS_BY_COLOUR_TYPE: Readonly<Record<number, number>> = { 2: 3, 6: 4 };
const ScanlineFilter = { Sub: 1, Up: 2, Average: 3, Paeth: 4 } as const;

function* chunksOf(png: Buffer): Generator<{ type: string; data: Buffer }> {
  let offset = SIGNATURE_BYTES;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const dataStart = offset + 8;
    const checksumStart = dataStart + length;
    yield { type: png.toString('ascii', offset + 4, dataStart), data: png.subarray(dataStart, checksumStart) };
    offset = checksumStart + 4;
  }
}

function readHeader(data: Buffer): { width: number; height: number; channels: number } {
  const [bitDepth, colourType, , , interlace] = data.subarray(8);
  const channels = CHANNELS_BY_COLOUR_TYPE[colourType];
  if (bitDepth !== 8 || interlace !== 0 || channels === undefined) {
    throw new Error(`unsupported PNG: bit depth ${bitDepth}, colour type ${colourType}, interlace ${interlace}`);
  }
  return { width: data.readUInt32BE(0), height: data.readUInt32BE(4), channels };
}

/** The neighbour closest to `left + up - upLeft`; ties go to the left one, then the one above. */
function paethPredictor(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const [distanceLeft, distanceUp, distanceUpLeft] = [left, up, upLeft].map((neighbour) =>
    Math.abs(estimate - neighbour)
  );
  if (distanceLeft <= distanceUp && distanceLeft <= distanceUpLeft) return left;
  return distanceUp <= distanceUpLeft ? up : upLeft;
}

function predictByte(filter: number, left: number, up: number, upLeft: number): number {
  switch (filter) {
    case ScanlineFilter.Sub:
      return left;
    case ScanlineFilter.Up:
      return up;
    case ScanlineFilter.Average:
      return (left + up) >> 1;
    case ScanlineFilter.Paeth:
      return paethPredictor(left, up, upLeft);
    default:
      return 0;
  }
}

function unfilterScanlines(filteredScanlines: Buffer, bytesPerRow: number, height: number, channels: number): Buffer {
  const pixels = Buffer.alloc(bytesPerRow * height);
  for (let row = 0; row < height; row++) {
    const filterAt = row * (bytesPerRow + 1);
    const filter = filteredScanlines[filterAt];
    const rowStart = row * bytesPerRow;
    for (let column = 0; column < bytesPerRow; column++) {
      const at = rowStart + column;
      const left = column >= channels ? pixels[at - channels] : 0;
      const up = row > 0 ? pixels[at - bytesPerRow] : 0;
      const upLeft = row > 0 && column >= channels ? pixels[at - bytesPerRow - channels] : 0;
      pixels[at] = (filteredScanlines[filterAt + 1 + column] + predictByte(filter, left, up, upLeft)) & 0xff;
    }
  }
  return pixels;
}

/** Decodes an 8-bit, non-interlaced RGB or RGBA PNG (what Chrome screenshots are). */
export function decodePng(png: Buffer): Png {
  const chunks = Array.from(chunksOf(png));
  const header = chunks.find(({ type }) => type === 'IHDR');
  if (!header) throw new Error('unsupported PNG: no header');
  const { width, height, channels } = readHeader(header.data);
  const compressedPixels = Buffer.concat(chunks.filter(({ type }) => type === 'IDAT').map(({ data }) => data));
  const pixels = unfilterScanlines(zlib.inflateSync(compressedPixels), width * channels, height, channels);
  return {
    width,
    height,
    pixel: (x, y) => {
      const start = (Math.floor(y) * width + Math.floor(x)) * channels;
      return [pixels[start], pixels[start + 1], pixels[start + 2]];
    }
  };
}
