// Saving reader-mode images to the photo library (#33): one image from the
// long-press menu, or every image of the article at once.
//
// Flow per image: download into the cache dir → add to the library
// (expo-media-library, write-only access: no album, no reading the user's
// photos) → delete the temp file. Sites that block hotlinking fail; the bulk
// save reports how many did.

import { ActionSheetIOS, Alert, Linking, Platform, Share } from 'react-native'
import { Directory, File, Paths } from 'expo-file-system'
import { Asset, requestPermissionsAsync } from 'expo-media-library'

// Images whose width or height attribute is below this are icons or 1×1
// tracking pixels, not article images
const MIN_SIDE = 48

const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/heic': 'heic',
}
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|heic)$/i

// ---- URLs -----------------------------------------------------------------------

// Resolves `href` against `base` without relying on the URL global (RN's is
// partial). Handles absolute, protocol-relative, root-relative and relative.
export function resolveUrl(href, base) {
  const raw = (href ?? '').trim()
  if (!raw) return null
  if (/^https?:\/\//i.test(raw)) return raw
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return null // data:, blob:, javascript: …
  const m = /^(https?:)\/\/([^/?#]+)([^?#]*)/i.exec(base ?? '')
  if (!m) return null
  const [, protocol, host, path] = m
  if (raw.startsWith('//')) return `${protocol}${raw}`
  if (raw.startsWith('/')) return `${protocol}//${host}${raw}`
  const dir = path.replace(/[^/]*$/, '') || '/'
  const parts = []
  for (const seg of `${dir}${raw}`.split('/')) {
    if (seg === '..') parts.pop()
    else if (seg !== '.') parts.push(seg)
  }
  return `${protocol}//${host}${parts.join('/').replace(/^\/?/, '/')}`
}

// The largest candidate of a srcset ("a.jpg 480w, b.jpg 1080w" or "… 2x")
function largestFromSrcset(srcset) {
  let best = null
  let bestScore = -1
  for (const part of (srcset ?? '').split(/,\s+(?=\S)/)) {
    const [url, descriptor = '1x'] = part.trim().split(/\s+/)
    if (!url) continue
    const n = parseFloat(descriptor)
    // widths (480w) outrank densities (2x)
    const score = descriptor.endsWith('w') ? n : descriptor.endsWith('x') ? n * 0.001 : 0
    if (score > bestScore) {
      best = url
      bestScore = score
    }
  }
  return best
}

function isSvg(url) {
  return /\.svgz?(?:$|[?#])/i.test(url) || /image\/svg/i.test(url)
}

// Best full-size URL for one <img>'s attributes, or null. Lazy-loading
// attributes win over `src`, which is often a placeholder then.
export function imageUrlFromAttributes(attrs, baseUrl) {
  const candidates = [
    largestFromSrcset(attrs['data-srcset']),
    largestFromSrcset(attrs.srcset),
    attrs['data-src'],
    attrs['data-lazy-src'],
    attrs['data-original'],
    attrs.src,
  ]
  for (const c of candidates) {
    const url = resolveUrl(c, baseUrl)
    if (url && !isSvg(url)) return url
  }
  return null
}

function tooSmall(attrs) {
  const w = parseInt(attrs.width, 10)
  const h = parseInt(attrs.height, 10)
  return (Number.isFinite(w) && w < MIN_SIDE) || (Number.isFinite(h) && h < MIN_SIDE)
}

function parseAttributes(tag) {
  const attrs = {}
  const re = /([^\s"'<>/=]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let m
  // skip the tag name
  re.exec(tag)
  while ((m = re.exec(tag))) {
    const value = m[2] ?? m[3] ?? m[4] ?? ''
    attrs[m[1].toLowerCase()] = value.replace(/&amp;/g, '&')
  }
  return attrs
}

// Every saveable image URL in the article HTML, in order, without
// duplicates, SVGs or tiny (tracking / icon) images
export function extractImageUrls(html, baseUrl) {
  const urls = []
  const seen = new Set()
  for (const [tag] of (html ?? '').matchAll(/<img\b[^>]*>/gi)) {
    const attrs = parseAttributes(tag.slice(1, -1))
    if (tooSmall(attrs)) continue
    const url = imageUrlFromAttributes(attrs, baseUrl)
    if (!url || seen.has(url)) continue
    seen.add(url)
    urls.push(url)
  }
  return urls
}

// ---- Download / save ---------------------------------------------------------------

let tempSeq = 0

// Downloads into its own temp dir; the file gets an image extension so the
// photo library accepts it. Caller deletes the returned dir.
async function downloadImage(url) {
  tempSeq += 1
  const dir = new Directory(Paths.cache, 'feedown-images', `${Date.now()}-${tempSeq}`)
  dir.create({ intermediates: true, idempotent: true })
  try {
    let file = await File.downloadFileAsync(url, dir, { idempotent: true })
    if (!IMAGE_EXT.test(file.name)) {
      const ext = EXT_BY_MIME[(file.type ?? '').split(';')[0].trim().toLowerCase()]
      if (!ext) throw new Error(`not an image (${file.type || 'unknown type'})`)
      const named = new File(dir, `image.${ext}`)
      await file.move(named)
      file = named
    }
    return { dir, file }
  } catch (e) {
    try {
      dir.delete()
    } catch {
      /* already gone */
    }
    throw e
  }
}

function removeDir(dir) {
  try {
    dir.delete()
  } catch {
    /* already gone */
  }
}

// true when allowed; otherwise shows how to allow it and returns false
export async function ensureSavePermission() {
  const res = await requestPermissionsAsync(true)
  if (res.granted) return true
  Alert.alert(
    'Photo access needed',
    'Allow FeedOwn to add photos in Settings to save images.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Open Settings', onPress: () => Linking.openSettings() },
    ],
  )
  return false
}

// Saves one image; throws on failure. Call ensureSavePermission() first.
export async function saveImageToLibrary(url) {
  const { dir, file } = await downloadImage(url)
  try {
    await Asset.create(file.uri)
  } finally {
    removeDir(dir)
  }
}

// Saves each URL in turn. onProgress(done, total). Returns { saved, failed }.
export async function saveImagesToLibrary(urls, { onProgress, shouldStop } = {}) {
  let saved = 0
  let failed = 0
  for (const url of urls) {
    if (shouldStop?.()) break
    try {
      await saveImageToLibrary(url)
      saved += 1
    } catch (e) {
      console.warn('[images] save failed:', url, e?.message ?? e)
      failed += 1
    }
    onProgress?.(saved + failed, urls.length)
  }
  return { saved, failed }
}

// iOS shares the image itself; Android's Share only takes text, so it
// shares the URL
async function shareImage(url) {
  if (Platform.OS !== 'ios') {
    await Share.share({ message: url })
    return
  }
  const { dir, file } = await downloadImage(url)
  try {
    await Share.share({ url: file.uri })
  } finally {
    removeDir(dir)
  }
}

// ---- Long-press menu -------------------------------------------------------------

async function runSave(url, notify) {
  if (!(await ensureSavePermission())) return
  try {
    await saveImageToLibrary(url)
    notify?.({ ok: true, title: 'Saved to Photos' })
  } catch (e) {
    console.warn('[images] save failed:', url, e?.message ?? e)
    notify?.({ ok: false, title: 'Could not save image', body: 'The site may not allow downloading it.' })
  }
}

async function runShare(url, notify) {
  try {
    await shareImage(url)
  } catch (e) {
    console.warn('[images] share failed:', url, e?.message ?? e)
    notify?.({ ok: false, title: 'Could not share image' })
  }
}

// notify({ ok, title, body? }) reports the result (toast)
export function showImageMenu(url, notify) {
  if (!url) return
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      { options: ['Save to Photos', 'Share', 'Cancel'], cancelButtonIndex: 2 },
      (i) => {
        if (i === 0) runSave(url, notify)
        else if (i === 1) runShare(url, notify)
      },
    )
    return
  }
  Alert.alert('Image', undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Share', onPress: () => runShare(url, notify) },
    { text: 'Save', onPress: () => runSave(url, notify) },
  ])
}
