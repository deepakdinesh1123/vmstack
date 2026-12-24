export class TerminalRingBuffer {
  private readonly maxBytes: number
  private chunks: Buffer[] = []
  private totalBytes = 0

  constructor(maxBytes = 128 * 1024) {
    this.maxBytes = Math.max(1, maxBytes)
  }

  append(data: string | Buffer): void {
    const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data
    if (buf.length === 0) return

    if (buf.length >= this.maxBytes) {
      this.chunks = [Buffer.from(buf.subarray(buf.length - this.maxBytes))]
      this.totalBytes = this.maxBytes
      return
    }

    this.chunks.push(buf)
    this.totalBytes += buf.length

    while (this.totalBytes > this.maxBytes && this.chunks.length > 0) {
      const overflow = this.totalBytes - this.maxBytes
      const first = this.chunks[0]
      if (first.length <= overflow) {
        this.chunks.shift()
        this.totalBytes -= first.length
      } else {
        this.chunks[0] = first.subarray(overflow)
        this.totalBytes -= overflow
      }
    }
  }

  getContents(): string {
    if (this.chunks.length === 0) return ''
    return Buffer.concat(this.chunks, this.totalBytes).toString('utf8')
  }

  clear(): void {
    this.chunks = []
    this.totalBytes = 0
  }
}
