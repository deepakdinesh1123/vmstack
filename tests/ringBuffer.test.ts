import { describe, expect, it } from 'vitest'
import { TerminalRingBuffer } from '../src/main/vm/ringBuffer'

describe('TerminalRingBuffer', () => {
  it('stores appended chunks and replays them in order', () => {
    const buf = new TerminalRingBuffer(1024)
    buf.append('hello ')
    buf.append('world\r\n')
    expect(buf.getContents()).toBe('hello world\r\n')
  })

  it('truncates oldest bytes when exceeding max capacity', () => {
    const buf = new TerminalRingBuffer(10)
    buf.append('123456')
    buf.append('7890')
    expect(buf.getContents()).toBe('1234567890')

    buf.append('ABCD')
    expect(buf.getContents()).toBe('567890ABCD')
  })

  it('handles a single chunk larger than capacity by keeping only the tail', () => {
    const buf = new TerminalRingBuffer(5)
    buf.append('abcdefghij')
    expect(buf.getContents()).toBe('fghij')
  })

  it('clears buffer contents cleanly', () => {
    const buf = new TerminalRingBuffer(64)
    buf.append('some output')
    buf.clear()
    expect(buf.getContents()).toBe('')
  })
})
