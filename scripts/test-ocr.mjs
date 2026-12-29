// =============================================================================
// scripts/test-ocr.mjs — Real-image offline Tesseract.js OCR benchmark
// VibeMacros
//
// Runs the EXACT production pixel preprocessor (`preprocessRgbaForOcr`),
// Tesseract configuration (`OCR_PSM_MODE`, `OCR_ROTATE_AUTO`, `OCR_MAX_DIM`),
// local `frontend/public/tesseract/eng.traineddata`, and `parseNutritionLabelText()`
// against every photo in `tests/images/`.
//
// Usage: node scripts/test-ocr.mjs [--psm=6] [--rotate] [--maxdim=1600] [--raw]
// =============================================================================

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const IMAGES_DIR = path.join(ROOT, 'tests', 'images')
const TESSERACT_DIR = path.join(ROOT, 'frontend', 'public', 'tesseract')
const TMP_DIR = path.join(os.tmpdir(), 'vibemacros-ocr-bench')

const require = createRequire(import.meta.url)
const Tesseract = require(path.join(ROOT, 'frontend', 'node_modules', 'tesseract.js'))

const ocrMod = await import(
  `file://${path.join(ROOT, 'frontend', 'src', 'lib', 'nutrition-ocr.ts').replace(/\\/g, '/')}`
)

const {
  preprocessRgbaForOcr,
  estimateSkewAngle,
  parseNutritionLabelText,
  OCR_MAX_DIM,
  OCR_PSM_MODE,
  OCR_FALLBACK_PSM_MODE,
  OCR_ROTATE_AUTO,
} = ocrMod

// CLI overrides for rapid ablation benchmarking
const args = process.argv.slice(2)
const psmArg = args.find((a) => a.startsWith('--psm='))
const maxDimArg = args.find((a) => a.startsWith('--maxdim='))
const showRaw = args.includes('--raw')
const singlePass = Boolean(psmArg) || args.includes('--single')
const useRotateAuto = args.includes('--rotate') ? true : args.includes('--no-rotate') ? false : OCR_ROTATE_AUTO
const psmMode = psmArg ? psmArg.split('=')[1] : OCR_PSM_MODE
const maxDim = maxDimArg ? Number(maxDimArg.split('=')[1]) : OCR_MAX_DIM

// UK Fulfil Chocolate Salted Caramel ground truth
const GROUND_TRUTH_100G = { calories: 370, fat_g: 15, carbs_g: 29, protein_g: 37 }
const GROUND_TRUTH_40G = { calories: 148, fat_g: 6, carbs_g: 11, protein_g: 15 }

// Resolve actual Python executable (handles pyenv-win python.bat shim cleanly)
function resolvePythonExe() {
  if (process.env.PYTHON_EXE) return process.env.PYTHON_EXE
  try {
    const out = execFileSync('cmd.exe', ['/c', 'pyenv', 'which', 'python'], {
      encoding: 'utf8',
    }).trim().split(/\r?\n/)[0]
    if (out && fs.existsSync(out)) return out
  } catch {
    // Fallback to python
  }
  return 'python'
}

const PYTHON_EXE = resolvePythonExe()

function decodeAndResizeToRgba(srcPath, maxDimension) {
  const py = [
    'import sys, json',
    'from PIL import Image, ImageOps',
    'img = ImageOps.exif_transpose(Image.open(sys.argv[1])).convert("RGBA")',
    'w, h = img.size',
    'm = int(sys.argv[2])',
    'if w > m or h > m:',
    '  s = min(m / w, m / h)',
    '  img = img.resize((max(1, round(w*s)), max(1, round(h*s))), Image.Resampling.LANCZOS)',
    'raw_path = sys.argv[3]',
    'with open(raw_path, "wb") as f: f.write(img.tobytes())',
    'print(json.dumps({"w": img.size[0], "h": img.size[1]}))',
  ].join('\n')

  const rawPath = path.join(TMP_DIR, `${path.basename(srcPath)}.rgba`)
  const out = execFileSync(PYTHON_EXE, ['-c', py, srcPath, String(maxDimension), rawPath], {
    encoding: 'utf8',
  })
  const { w, h } = JSON.parse(out.trim())
  const buf = fs.readFileSync(rawPath)
  const pixels = new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.byteLength)
  return { pixels, width: w, height: h, rawPath }
}

function encodeRgbaToPng(pixels, width, height, dstPngPath) {
  const rawPath = `${dstPngPath}.rgba`
  fs.writeFileSync(rawPath, Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength))
  const py = [
    'import sys',
    'from PIL import Image',
    'with open(sys.argv[1], "rb") as f: data = f.read()',
    'img = Image.frombytes("RGBA", (int(sys.argv[2]), int(sys.argv[3])), data)',
    'img.save(sys.argv[4], "PNG")',
  ].join('\n')
  execFileSync(PYTHON_EXE, ['-c', py, rawPath, String(width), String(height), dstPngPath])
  fs.unlinkSync(rawPath)
}

function rotateRgbaWithPython(pixels, width, height, deg, dstPngPath) {
  const rawPath = `${dstPngPath}.in.rgba`
  const outRawPath = `${dstPngPath}.out.rgba`
  fs.writeFileSync(rawPath, Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength))
  const py = [
    'import sys, json',
    'from PIL import Image',
    'with open(sys.argv[1], "rb") as f: data = f.read()',
    'img = Image.frombytes("RGBA", (int(sys.argv[2]), int(sys.argv[3])), data)',
    'rot = img.rotate(float(sys.argv[4]), resample=Image.Resampling.BICUBIC, expand=True, fillcolor=(255,255,255,255))',
    'with open(sys.argv[5], "wb") as f: f.write(rot.tobytes())',
    'print(json.dumps({"w": rot.size[0], "h": rot.size[1]}))',
  ].join('\n')
  const { w, h } = JSON.parse(
    execFileSync(PYTHON_EXE, ['-c', py, rawPath, String(width), String(height), String(deg), outRawPath], {
      encoding: 'utf8',
    }).trim()
  )
  fs.unlinkSync(rawPath)
  const buf = fs.readFileSync(outRawPath)
  fs.unlinkSync(outRawPath)
  return { pixels: new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.byteLength), width: w, height: h }
}

function matchField(actual, target100, target40) {
  if (actual === undefined) return { ok100: false, ok40: false, cell: '  —  ' }
  const ok100 = Math.abs(actual - target100) <= 0.5
  const ok40 = Math.abs(actual - target40) <= 0.5
  const tag = ok100 ? '✓' : ok40 ? '~' : '✗'
  return { ok100, ok40, cell: `${tag} ${actual}`.padEnd(6) }
}

async function main() {
  fs.mkdirSync(TMP_DIR, { recursive: true })
  const files = fs
    .readdirSync(IMAGES_DIR)
    .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
    .sort()

  if (files.length === 0) {
    console.error(`No images found in ${IMAGES_DIR}`)
    process.exit(1)
  }

  console.log(
    `Benchmark config: PSM=${psmMode}, rotateAuto=${useRotateAuto}, maxDim=${maxDim}, images=${files.length}`
  )
  console.log(
    `Target (per 100g): Cal=${GROUND_TRUTH_100G.calories}, Fat=${GROUND_TRUTH_100G.fat_g}, Carbs=${GROUND_TRUTH_100G.carbs_g}, Prot=${GROUND_TRUTH_100G.protein_g}`
  )
  console.log(`(✓ = matches Per 100g, ~ = matches Per 40g, ✗ = mismatch/missing)\n`)

  const worker = await Tesseract.createWorker('eng', 1, {
    langPath: TESSERACT_DIR,
    gzip: false,
    cacheMethod: 'none',
  })
  await worker.setParameters({ tessedit_pageseg_mode: psmMode })

  let totalMatched100 = 0
  let totalFields = 0
  const rows = []

  try {
    for (const file of files) {
      const srcPath = path.join(IMAGES_DIR, file)
      const t0 = Date.now()
      const decoded = decodeAndResizeToRgba(srcPath, maxDim)
      fs.unlinkSync(decoded.rawPath)
      const skewDeg = estimateSkewAngle(decoded.pixels, decoded.width, decoded.height)
      const pngPath = path.join(TMP_DIR, `${file}.png`)
      const oriented =
        Math.abs(skewDeg) >= 0.75
          ? rotateRgbaWithPython(decoded.pixels, decoded.width, decoded.height, skewDeg, pngPath)
          : { pixels: decoded.pixels, width: decoded.width, height: decoded.height }
      preprocessRgbaForOcr(oriented.pixels, oriented.width, oriented.height)
      encodeRgbaToPng(oriented.pixels, oriented.width, oriented.height, pngPath)

      await worker.setParameters({ tessedit_pageseg_mode: psmMode })
      const rec = await worker.recognize(pngPath, useRotateAuto ? { rotateAuto: true } : {})
      let text = rec?.data?.text ?? ''
      let parsed = parseNutritionLabelText(text)
      const pass1Found = [parsed.calories, parsed.fat_g, parsed.carbs_g, parsed.protein_g].filter(
        (v) => v !== undefined
      ).length

      if (!singlePass && pass1Found < 3 && OCR_FALLBACK_PSM_MODE !== psmMode) {
        await worker.setParameters({ tessedit_pageseg_mode: OCR_FALLBACK_PSM_MODE })
        const rec2 = await worker.recognize(pngPath, useRotateAuto ? { rotateAuto: true } : {})
        const text2 = rec2?.data?.text ?? ''
        if (text2.trim()) {
          text = text.trim() ? `${text.trim()}\n${text2.trim()}` : text2.trim()
          parsed = parseNutritionLabelText(text)
        }
      }
      const elapsedMs = Date.now() - t0

      const c = matchField(parsed.calories, GROUND_TRUTH_100G.calories, GROUND_TRUTH_40G.calories)
      const f = matchField(parsed.fat_g, GROUND_TRUTH_100G.fat_g, GROUND_TRUTH_40G.fat_g)
      const cb = matchField(parsed.carbs_g, GROUND_TRUTH_100G.carbs_g, GROUND_TRUTH_40G.carbs_g)
      const p = matchField(parsed.protein_g, GROUND_TRUTH_100G.protein_g, GROUND_TRUTH_40G.protein_g)
      const score = [c, f, cb, p].filter((x) => x.ok100).length
      totalMatched100 += score
      totalFields += 4

      rows.push({
        file: `${file.slice(0, 8)} (${skewDeg >= 0 ? '+' : ''}${skewDeg.toFixed(1)}°)`,
        cal: c.cell,
        fat: f.cell,
        carbs: cb.cell,
        prot: p.cell,
        score: `${score}/4`,
        basis: parsed.basis,
        ms: elapsedMs,
        text,
      })
    }
  } finally {
    await worker.terminate()
  }

  console.log('Image    | Cal    | Fat    | Carbs  | Prot   | Score | Basis     | Time')
  console.log('---------+--------+--------+--------+--------+-------+-----------+-------')
  for (const r of rows) {
    console.log(
      `${r.file} | ${r.cal} | ${r.fat} | ${r.carbs} | ${r.prot} | ${r.score.padEnd(5)} | ${r.basis.padEnd(9)} | ${r.ms}ms`
    )
  }
  console.log(
    `\nTOTAL (Per 100g exact): ${totalMatched100}/${totalFields} (${Math.round((totalMatched100 / totalFields) * 100)}%)`
  )

  if (showRaw) {
    for (const r of rows) {
      console.log(`\n=== RAW OCR: ${r.file} (${r.score}) ===`)
      console.log(r.text.trim())
    }
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
