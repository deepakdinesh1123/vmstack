import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { Play, TerminalSquare } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { VmView } from '../../shared/types'
import { Button } from './ui/button'

interface TerminalTabProps {
  vm: VmView
  onStart: (id: string) => void
}

export function TerminalTab({ vm, onStart }: TerminalTabProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const term = new Terminal({
      fontFamily: '"SF Mono", "JetBrains Mono", "Cascadia Code", Menlo, monospace',
      fontSize: 12.5,
      lineHeight: 1.35,
      cursorBlink: true,
      scrollback: 5000,
      theme: {
        background: '#111113',
        foreground: '#e4e4e7',
        cursor: '#7c86e8',
        selectionBackground: 'rgba(94, 106, 210, 0.35)'
      }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(el)
    fit.fit()

    termRef.current = term
    fitRef.current = fit

    // Replay buffered terminal output from VmManager
    let disposed = false
    void window.vmstack.attachTerminal(vm.id).then((replay) => {
      if (!disposed && replay) {
        term.write(replay)
      }
    })

    const unsubData = window.vmstack.onTerminalData((ev) => {
      if (ev.vmId === vm.id) {
        term.write(ev.data)
      }
    })

    const onInputDisposable = term.onData((data) => {
      window.vmstack.writeTerminal(vm.id, data)
    })

    const sendResize = () => {
      try {
        fit.fit()
        window.vmstack.resizeTerminal(vm.id, term.cols, term.rows)
      } catch {
        // ignore resize errors while hidden
      }
    }

    const observer = new ResizeObserver(() => sendResize())
    observer.observe(el)
    sendResize()

    return () => {
      disposed = true
      observer.disconnect()
      onInputDisposable.dispose()
      unsubData()
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [vm.id])

  const isStopped = vm.runtime.status === 'stopped' || vm.runtime.status === 'error'

  return (
    <div className="relative h-full w-full bg-[#111113]">
      <div ref={containerRef} className="h-full w-full p-3" />

      {isStopped && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#111113]/85 backdrop-blur-[2px]">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-400">
            <TerminalSquare className="h-5 w-5" />
          </div>
          <p className="mt-3 text-[13px] font-medium text-zinc-200">
            {vm.name} is {vm.runtime.status === 'error' ? 'in an error state' : 'stopped'}
          </p>
          {vm.runtime.error && (
            <p className="mt-1 max-w-md text-center text-[11.5px] text-red-400">
              {vm.runtime.error}
            </p>
          )}
          <Button variant="primary" size="md" className="mt-4" onClick={() => onStart(vm.id)}>
            <Play className="h-3.5 w-3.5" />
            Start Machine
          </Button>
        </div>
      )}
    </div>
  )
}
