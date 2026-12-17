const endSignature = 0x06054b50
const directorySignature = 0x02014b50
const endSize = 22
const recordSize = 46
const previewBytes = 256 * 1024
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const cp437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ '
const previews = new WeakMap<Blob, Promise<string[]>>()

async function readDirectory(file: Blob): Promise<string[]> {
  const tailStart = Math.max(0, file.size - endSize - 0xffff)
  const tail = new DataView(await file.slice(tailStart).arrayBuffer())
  for (let end = tail.byteLength - endSize; end >= 0; end--) {
    if (tail.getUint32(end, true) !== endSignature ||
      end + endSize + tail.getUint16(end + 20, true) !== tail.byteLength) continue

    const entries = tail.getUint16(end + 10, true)
    const size = tail.getUint32(end + 12, true)
    const start = tail.getUint32(end + 16, true)
    if (tail.getUint32(end + 4, true) !== 0 || tail.getUint16(end + 8, true) !== entries ||
      entries === 0xffff || size === 0xffffffff || start === 0xffffffff ||
      entries * recordSize > size || start + size > tailStart + end) continue
    if (!entries) return []

    const directory = new DataView(await file.slice(start, start + Math.min(size, previewBytes)).arrayBuffer())
    const names: string[] = []
    let offset = 0
    for (let index = 0; index < entries && names.length < 3; index++) {
      if (offset + recordSize > directory.byteLength) break
      if (directory.getUint32(offset, true) !== directorySignature) return []
      const nameLength = directory.getUint16(offset + 28, true)
      const nameStart = offset + recordSize
      const next = nameStart + nameLength + directory.getUint16(offset + 30, true) + directory.getUint16(offset + 32, true)
      if (next > size) return []
      if (nameStart + nameLength > directory.byteLength) break

      const attrs = directory.getUint32(offset + 38, true)
      const flags = directory.getUint16(offset + 8, true)
      offset = next
      if ((attrs & 0x10) || (attrs >>> 28) === 4) continue

      const bytes = new Uint8Array(directory.buffer, nameStart, nameLength)
      let path: string
      try {
        path = utf8.decode(bytes)
      } catch {
        if (flags & 0x800) continue
        path = Array.from(bytes, byte => byte < 128 ? String.fromCharCode(byte) : cp437[byte - 128]).join('')
      }
      const name = path.split(/[\\/]/).at(-1)
      if (name?.trim() && !name.includes('\0')) names.push(name)
    }
    return names
  }
  return []
}

export function zipPreview(file: Blob): Promise<string[]> {
  let pending = previews.get(file)
  if (!pending) {
    pending = readDirectory(file).catch(() => [])
    previews.set(file, pending)
  }
  return pending
}
