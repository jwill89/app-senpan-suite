/** Browser downloads, shared by every "save this file" path so they behave alike. */

/**
 * The file name a download's `Content-Disposition` gives: its RFC 6266 `filename*`
 * (UTF-8, percent-encoded) when there is one, else its plain `filename`; null for none.
 */
export function dispositionFileName(header: string | null): string | null {
  if (!header) {
    return null
  }
  const encoded = /filename\*\s*=\s*[^']*'[^']*'([^;]+)/i.exec(header)?.[1]
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim())
    } catch {
      // Not valid percent-encoding: fall back to the plain name.
    }
  }
  const plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i.exec(header)
  const name = (plain?.[1]?.replace(/\\(.)/g, '$1') ?? plain?.[2] ?? '').trim()
  return name || null
}

/**
 * Saves a blob as a file.
 *
 * The ordering matters and is easy to get subtly wrong: the anchor has to be in
 * the document for some engines to honor the click, and the object URL must NOT
 * be revoked in the same task as the click. Revoking immediately relies on the
 * browser having already snapshotted the blob at navigation time, which is not
 * guaranteed - on engines that resolve the URL asynchronously the download simply
 * never starts, with no error anywhere.
 */
export function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revoke once the download has had a chance to start, never in this same task.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
