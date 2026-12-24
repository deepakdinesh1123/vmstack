import { Monitor, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { VmView } from '../../shared/types'
import { Button } from './ui/button'

interface DisplayTabProps {
  vm: VmView
  onStart: (id: string) => void
}

export function DisplayTab({ vm, onStart }: DisplayTabProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [hasFrame, setHasFrame] = useState(false)
  const [resolution, setResolution] = useState<{ width: number; height: number } | null>(null)

  const isRunning = vm.runtime.status === 'running'

  useEffect(() => {
    setHasFrame(false)
    setResolution(null)
    if (!isRunning) return

    window.vmstack.subscribeDisplay(vm.id, true)

    const unsubFrame = window.vmstack.onDisplayFrame((ev) => {
      if (ev.vmId !== vm.id) return
      const canvas = canvasRef.current
      if (!canvas) return

      if (canvas.width !== ev.width || canvas.height !== ev.height) {
        canvas.width = ev.width
        canvas.height = ev.height
        setResolution({ width: ev.width, height: ev.height })
      }

      const ctx = canvas.getContext('2d')
      if (ctx) {
        const clamped = new Uint8ClampedArray(ev.data)
        ctx.putImageData(new ImageData(clamped, ev.width, ev.height), 0, 0)
        setHasFrame(true)
      }
    })

    const unsubInactive = window.vmstack.onDisplayInactive((vmId) => {
      if (vmId === vm.id) {
        setHasFrame(false)
      }
    })

    const el = containerRef.current
    let resizeObserver: ResizeObserver | null = null
    if (el) {
      const sendSize = () => {
        const rect = el.getBoundingClientRect()
        const width = Math.max(320, Math.floor(rect.width / 2) * 2)
        const height = Math.max(240, Math.floor(rect.height / 2) * 2)
        if (width > 0 && height > 0) {
          window.vmstack.resizeDisplay(vm.id, width, height)
        }
      }
      resizeObserver = new ResizeObserver(sendSize)
      resizeObserver.observe(el)
      sendSize()
    }

    return () => {
      resizeObserver?.disconnect()
      unsubFrame()
      unsubInactive()
      window.vmstack.subscribeDisplay(vm.id, false)
    }
  }, [vm.id, isRunning])

  const getNormalizedCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = rect.width > 0 ? Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) : 0
    const y = rect.height > 0 ? Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)) : 0
    return { x, y }
  }

  return (
    <div
      ref={containerRef}
      className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[#111113]"
    >
      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label={`${vm.name} graphical display`}
        onContextMenu={(e) => e.preventDefault()}
        onMouseMove={(e) => {
          if (!hasFrame) return
          const { x, y } = getNormalizedCoords(e)
          window.vmstack.sendDisplayInput(vm.id, {
            kind: 'move',
            x,
            y,
            dx: e.movementX,
            dy: e.movementY
          })
        }}
        onMouseDown={(e) => {
          e.currentTarget.focus()
          if (!hasFrame) return
          window.vmstack.sendDisplayInput(vm.id, {
            kind: 'button',
            button: e.button,
            down: true
          })
        }}
        onMouseUp={(e) => {
          if (!hasFrame) return
          window.vmstack.sendDisplayInput(vm.id, {
            kind: 'button',
            button: e.button,
            down: false
          })
        }}
        onWheel={(e) => {
          if (!hasFrame) return
          const clicks = e.deltaY < 0 ? 1 : -1
          window.vmstack.sendDisplayInput(vm.id, { kind: 'wheel', clicks })
        }}
        onKeyDown={(e) => {
          if (!hasFrame) return
          e.preventDefault()
          window.vmstack.sendDisplayInput(vm.id, { kind: 'key', code: e.code, down: true })
        }}
        onKeyUp={(e) => {
          if (!hasFrame) return
          e.preventDefault()
          window.vmstack.sendDisplayInput(vm.id, { kind: 'key', code: e.code, down: false })
        }}
        onBlur={() => {
          window.vmstack.sendDisplayInput(vm.id, { kind: 'releaseAll' })
        }}
        className="max-h-full max-w-full cursor-crosshair focus:outline-none"
        style={{ display: hasFrame ? 'block' : 'none' }}
      />

      {hasFrame && resolution && (
        <div className="font-mono-nums pointer-events-none absolute bottom-2.5 right-3 rounded-md border border-white/10 bg-black/60 px-2 py-0.5 text-[10.5px] text-zinc-300 backdrop-blur-xs">
          {resolution.width} × {resolution.height}
        </div>
      )}

      {!isRunning && (
        <div className="flex flex-col items-center justify-center p-6 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-400">
            <Monitor className="h-5 w-5" />
          </div>
          <p className="mt-3 text-[13px] font-medium text-zinc-200">{vm.name} is stopped</p>
          <Button variant="primary" size="md" className="mt-4" onClick={() => onStart(vm.id)}>
            <Play className="h-3.5 w-3.5" />
            Start Machine
          </Button>
        </div>
      )}

      {isRunning && !hasFrame && (
        <div className="flex max-w-md flex-col items-center justify-center p-6 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[#7C86E8]">
            <Monitor className="h-5 w-5" />
          </div>
          <p className="mt-3 text-[13px] font-medium text-zinc-200">
            Waiting for graphical output on <span className="font-mono-nums">/dev/fb0</span>
          </p>
          <p className="mt-1.5 text-[11.5px] text-zinc-400">
            Unkernel exposes a native framebuffer and evdev keyboard/mouse. Launch any Linux GUI
            compositor or framebuffer app from the Terminal tab to see it here.
          </p>
          <code className="font-mono-nums mt-3 rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] text-zinc-300 select-text">
            echo https://dl-cdn.alpinelinux.org/alpine/v3.24/community &gt;&gt; /etc/apk/repositories &amp;&amp; apk update &amp;&amp; apk add xorg-server xf86-video-fbdev xf86-input-libinput xinit fluxbox xterm
          </code>
        </div>
      )}
    </div>
  )
}
