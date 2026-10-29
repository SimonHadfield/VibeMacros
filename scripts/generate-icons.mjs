import fs from 'fs'
import path from 'path'
import zlib from 'zlib'

// Create a minimal uncompressed/deflated valid PNG of given width/height and RGBA color
function createPng(width, height, r, g, b, a = 255) {
  // Signature
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

  // IHDR
  const ihdrData = Buffer.alloc(13)
  ihdrData.writeUInt32BE(width, 0)
  ihdrData.writeUInt32BE(height, 4)
  ihdrData[8] = 8 // bit depth
  ihdrData[9] = 6 // color type RGBA
  ihdrData[10] = 0 // compression
  ihdrData[11] = 0 // filter
  ihdrData[12] = 0 // interlace
  const ihdrChunk = createChunk('IHDR', ihdrData)

  // Raw image data: height rows, each row starts with filter byte 0, then width * 4 bytes
  const rowLength = 1 + width * 4
  const rawData = Buffer.alloc(height * rowLength)
  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowLength
    rawData[rowOffset] = 0 // no filter
    for (let x = 0; x < width; x++) {
      const pxOffset = rowOffset + 1 + x * 4
      rawData[pxOffset] = r
      rawData[pxOffset + 1] = g
      rawData[pxOffset + 2] = b
      rawData[pxOffset + 3] = a
    }
  }

  // IDAT (compressed raw data)
  const compressed = zlib.deflateSync(rawData)
  const idatChunk = createChunk('IDAT', compressed)

  // IEND
  const iendChunk = createChunk('IEND', Buffer.alloc(0))

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk])
}

// CRC32 calculation for PNG chunk
function createChunk(type, data) {
  const len = data.length
  const typeBuf = Buffer.from(type, 'ascii')
  const body = Buffer.concat([typeBuf, data])
  const crc = crc32(body)

  const chunk = Buffer.alloc(4 + 4 + len + 4)
  chunk.writeUInt32BE(len, 0)
  typeBuf.copy(chunk, 4)
  data.copy(chunk, 8)
  chunk.writeUInt32BE(crc, 8 + len)
  return chunk
}

function crc32(buf) {
  let c = ~0
  for (let i = 0; i < buf.length; i++) {
    c = (c >>> 8) ^ table[(c ^ buf[i]) & 0xff]
  }
  return (~c) >>> 0
}

const table = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
  }
  table[i] = c >>> 0
}

// Generate icons
const iconsDir = path.resolve('frontend/public/icons')
if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir, { recursive: true })
}

// Electric Blue themed icons (#3B82F6) -> (59, 130, 246)
const png192 = createPng(192, 192, 59, 130, 246, 255)
fs.writeFileSync(path.join(iconsDir, 'icon-192.png'), png192)

const png512 = createPng(512, 512, 59, 130, 246, 255)
fs.writeFileSync(path.join(iconsDir, 'icon-512.png'), png512)

const favicon = createPng(32, 32, 59, 130, 246, 255)
fs.writeFileSync(path.resolve('frontend/public/favicon.ico'), favicon)

console.log('Successfully generated icon-192.png, icon-512.png, and favicon.ico!')

