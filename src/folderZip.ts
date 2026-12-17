const maxArchiveSize = 512 * 1024 * 1024
const maxEntryCount = 10_000
const readChunkSize = 1024 * 1024
const pathEncoder = new TextEncoder()
const utf8Flag = 1 << 11
const localHeaderSize = 30
const centralHeaderSize = 46
const endSize = 22

type Entry = { path: string, file?: File }
type ZipEntry = Entry & { encodedPath: Uint8Array<ArrayBuffer> }

export class FolderImportError extends Error {
  constructor(message: string, readonly englishMessage: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'FolderImportError'
  }
}

function invalidPath(path: string) {
  return new FolderImportError(`Некорректный путь в папке: ${path}`, `Invalid path in folder: ${path}`)
}

function readError(path: string, cause?: unknown) {
  return new FolderImportError(`Не удалось прочитать «${path}». Повторите импорт.`, `Could not read “${path}”. Retry the import.`, { cause })
}

function validateSegment(name: string, path: string) {
  if (!name || name === '.' || name === '..' || /[\\/\0]/.test(name) || /^[A-Za-z]:/.test(name)) {
    throw invalidPath(path)
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let bit = 0; bit < 8; bit++) {
    byte = (byte >>> 1) ^ (byte & 1 ? 0xedb88320 : 0)
  }
  return byte
})

async function fileCrc32(file: File, yieldIfNeeded: () => Promise<void>) {
  let crc = -1
  for (let offset = 0; offset < file.size; offset += readChunkSize) {
    const bytes = new Uint8Array(await file.slice(offset, offset + readChunkSize).arrayBuffer())
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff]
    await yieldIfNeeded()
  }
  return (crc ^ -1) >>> 0
}

function timestamp(ms: number) {
  const date = new Date(Math.min(new Date(2107, 11, 31, 23, 59, 58).getTime(),
    Math.max(new Date(1980, 0, 1).getTime(), ms || 0)))
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

async function buildZip(name: string, source: Iterable<Entry> | AsyncIterable<Entry>) {
  validateSegment(name, name)
  const entries: ZipEntry[] = []
  let archiveSize = endSize
  let lastYield = performance.now()
  async function yieldIfNeeded() {
    if (performance.now() - lastYield < 12) return
    await new Promise<void>(resolve => setTimeout(resolve, 0))
    lastYield = performance.now()
  }

  // Check sizes before reading any contents. ZIP32 records include headers and paths.
  for await (const entry of source) {
    if (entries.length === maxEntryCount) {
      throw new FolderImportError('В папке больше 10 000 файлов и подпапок.', 'The folder has more than 10,000 files and subfolders.')
    }
    const encodedPath = pathEncoder.encode(entry.path)
    if (encodedPath.byteLength > 0xffff) throw invalidPath(entry.path)
    archiveSize += localHeaderSize + centralHeaderSize + encodedPath.byteLength * 2 + (entry.file?.size ?? 0)
    if (archiveSize > maxArchiveSize) {
      throw new FolderImportError('Архив папки превышает 512 МиБ.', 'The folder archive exceeds 512 MiB.')
    }
    entries.push({ ...entry, encodedPath })
    await yieldIfNeeded()
  }

  const contents: BlobPart[] = []
  const directory: BlobPart[] = []
  let offset = 0
  let directorySize = 0
  for (const { path, file, encodedPath } of entries) {
    let crc = 0
    try {
      if (file) crc = await fileCrc32(file, yieldIfNeeded)
    } catch (error) {
      throw readError(path, error)
    }
    const size = file?.size ?? 0
    const { time, day } = timestamp(file?.lastModified ?? 0)
    const local = new DataView(new ArrayBuffer(localHeaderSize))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, utf8Flag, true)
    local.setUint16(10, time, true)
    local.setUint16(12, day, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, size, true)
    local.setUint32(22, size, true)
    local.setUint16(26, encodedPath.byteLength, true)
    contents.push(local.buffer, encodedPath)
    if (file) contents.push(file)

    const central = new DataView(new ArrayBuffer(centralHeaderSize))
    central.setUint32(0, 0x02014b50, true)
    central.setUint16(4, 20, true)
    central.setUint16(6, 20, true)
    central.setUint16(8, utf8Flag, true)
    central.setUint16(12, time, true)
    central.setUint16(14, day, true)
    central.setUint32(16, crc, true)
    central.setUint32(20, size, true)
    central.setUint32(24, size, true)
    central.setUint16(28, encodedPath.byteLength, true)
    central.setUint32(38, file ? 0 : 0x10, true)
    central.setUint32(42, offset, true)
    directory.push(central.buffer, encodedPath)
    offset += localHeaderSize + encodedPath.byteLength + size
    directorySize += centralHeaderSize + encodedPath.byteLength
    await yieldIfNeeded()
  }

  const end = new DataView(new ArrayBuffer(endSize))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, entries.length, true)
  end.setUint16(10, entries.length, true)
  end.setUint32(12, directorySize, true)
  end.setUint32(16, offset, true)
  return new File([...contents, ...directory, end.buffer], `${name}.zip`, { type: 'application/zip' })
}

function* selectedEntries(files: File[], root: string): Iterable<Entry> {
  for (const file of files) {
    const parts = file.webkitRelativePath.split('/')
    if (parts.length < 2 || parts.shift() !== root) throw invalidPath(file.webkitRelativePath)
    for (const part of parts) validateSegment(part, file.webkitRelativePath)
    yield { path: parts.join('/'), file }
  }
}

export async function folderZip(files: File[]): Promise<File> {
  if (!files.length) {
    throw new FolderImportError('Папка пуста. Чтобы сохранить пустую папку, перетащите её в Folder.', 'The folder is empty. Drag it into Folder to save it.')
  }
  const root = files[0].webkitRelativePath.split('/')[0]
  return buildZip(root, selectedEntries(files, root))
}

function entryFile(entry: FileSystemFileEntry, path: string): Promise<File> {
  return new Promise<File>((resolve, reject) => entry.file(resolve, reject))
    .catch(error => { throw readError(path, error) })
}

async function* directoryEntries(directory: FileSystemDirectoryEntry, prefix = ''): AsyncGenerator<Entry> {
  let reader: FileSystemDirectoryReader
  try {
    reader = directory.createReader()
  } catch (error) {
    throw readError(prefix || directory.name, error)
  }
  while (true) {
    const entries = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
      .catch(error => { throw readError(prefix || directory.name, error) })
    if (!entries.length) return
    for (const entry of entries) {
      const path = prefix + entry.name
      validateSegment(entry.name, path)
      if (entry.isDirectory) {
        yield { path: path + '/' }
        yield* directoryEntries(entry as FileSystemDirectoryEntry, path + '/')
      } else if (entry.isFile) {
        yield { path, file: await entryFile(entry as FileSystemFileEntry, path) }
      } else {
        throw readError(path)
      }
    }
  }
}

export async function droppedFiles(data: DataTransfer): Promise<File[]> {
  // The browser protects the data store again once the drop handler yields.
  const fallback = Array.from(data.files)
  const captured = Array.from(data.items).filter(item => item.kind === 'file').map(item => ({
    entry: item.webkitGetAsEntry?.(),
    file: item.getAsFile(),
  }))
  if (!captured.length) return fallback

  const files: File[] = []
  for (const { entry, file } of captured) {
    if (entry?.isDirectory) {
      const directory = entry as FileSystemDirectoryEntry
      files.push(await buildZip(directory.name, directoryEntries(directory)))
    } else if (file) {
      files.push(file)
    } else if (entry?.isFile) {
      files.push(await entryFile(entry as FileSystemFileEntry, entry.name))
    } else {
      throw readError(entry?.name || 'файл')
    }
  }
  return files
}
