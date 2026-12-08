// On-disk helpers for executorch model files (react-native-executorch 1.0).
//
// The fetcher only exposes download(): there is no size / delete / "is it
// downloaded" API. getResourceCachePath() (public since 1.0.0) gives the path
// download() writes a URL to, so we can stat and unlink the same files.

import { Platform } from 'react-native'
import RNBlobUtil from 'react-native-blob-util'
import { getResourceCachePath } from 'react-native-executorch'

// Same as the fetcher's RNE_DIRECTORY (src/fetcher/fetcher.ts in 1.0.0)
const RNE_DIRECTORY =
  Platform.OS === 'android'
    ? `${RNBlobUtil.fs.dirs.SDCardDir || RNBlobUtil.fs.dirs.DocumentDir}/react-native-executorch`
    : `${RNBlobUtil.fs.dirs.DocumentDir}/react-native-executorch`

export function cachePathFor(url) {
  return getResourceCachePath(url)
}

export function modelUrls(executorchModel) {
  if (!executorchModel) return []
  const { modelPath, tokenizerPath, tokenizerConfigPath } = executorchModel
  return [modelPath, tokenizerPath, tokenizerConfigPath].filter(Boolean)
}

async function fileSize(path) {
  try {
    const stat = await RNBlobUtil.fs.stat(path)
    return Number(stat.size) || 0
  } catch {
    return 0
  }
}

// Total bytes on disk for the model, or 0 unless every file is present
// (a half-downloaded model is not usable, so don't report a size for it).
export async function getDownloadedBytes(executorchModel) {
  const sizes = await Promise.all(modelUrls(executorchModel).map((u) => fileSize(cachePathFor(u))))
  if (sizes.length === 0 || sizes.some((s) => s === 0)) return 0
  return sizes.reduce((a, b) => a + b, 0)
}

// Deletes the model's files plus any partial-download leftovers. URLs in
// `keepUrls` are skipped: models of one family share tokenizer files (e.g.
// Qwen3 0.6B / 1.7B), so deleting one must not break the other.
export async function deleteModelFiles(executorchModel, keepUrls = []) {
  const keep = new Set(keepUrls)
  const targets = modelUrls(executorchModel).filter((u) => !keep.has(u))
  await Promise.all(
    targets.flatMap((u) => {
      const dest = cachePathFor(u)
      return [dest, `${dest}.partial`, `${dest}.chunk`].map((p) =>
        RNBlobUtil.fs.unlink(p).catch(() => {}),
      )
    }),
  )
}

// Deletes every file in the executorch cache directories: the 0.11 files
// ("<djb2>_name", now at different paths because 1.0 moved the registry to
// v1.0.0 URLs) and anything left by the 0.9 / legacy fetcher
// ("huggingface.co_..." names in <DocumentDir>/react-native-executorch).
// Only run from the one-time store migration, before any 1.0 download, so no
// current file is caught. Returns the number of entries deleted.
export async function removeAllModelFiles() {
  const dirs = [...new Set([RNE_DIRECTORY, `${RNBlobUtil.fs.dirs.DocumentDir}/react-native-executorch`])]
  let removed = 0
  for (const dir of dirs) {
    let entries
    try {
      entries = await RNBlobUtil.fs.ls(dir)
    } catch (e) {
      console.log(`[ai] model dir not readable (${dir}): ${e?.message ?? e}`)
      continue
    }
    await Promise.all(entries.map((name) => RNBlobUtil.fs.unlink(`${dir}/${name}`).catch(() => {})))
    removed += entries.length
  }
  return removed
}
