import { useEffect, useRef } from 'react'
import type { Office } from './office/engine'
import { characterSheet, ready } from './office/sprites'

/** the face of someone in the office */
export function Avatar({ office, role, id = '', size = 32 }: { office: Office; role: string; id?: string; size?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let stop = false
    ready.then(() => {
      const look = office.lookOf(id, role)
      const sheet = look && characterSheet(look)
      const g = canvas.current?.getContext('2d')
      if (stop || !sheet || !g) return
      g.clearRect(0, 0, 22, 22)
      g.drawImage(sheet, 16, 5, 16, 19, 3, 3, 16, 19) // head and shoulders of the standing, front-facing frame
    })
    return () => {
      stop = true
    }
  }, [office, role, id])
  return <canvas ref={canvas} width={22} height={22} aria-hidden className="pixel shrink-0 rounded-full bg-panel2" style={{ width: size, height: size }} />
}
