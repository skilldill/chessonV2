import { useEffect, useRef } from 'react'

export function RotatingPieces() {
  const king = useRef<HTMLDivElement>(null)
  const queen = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!king.current || !queen.current || typeof WebGL2RenderingContext === 'undefined') return

    const hosts = [king.current, queen.current]
    const cleanups: (() => void)[] = []
    let active = true
    void import('../lib/pieceScene').then(({ mountPieceScene }) => {
      if (active) hosts.forEach(host => cleanups.push(mountPieceScene(host)))
    }).catch(() => {
      // The menu remains usable if the decorative scene cannot load.
    })

    return () => {
      active = false
      cleanups.forEach(dispose => dispose())
    }
  }, [])

  return <>
    <div ref={king} className="home-piece home-piece--king" data-piece="king" aria-hidden="true" />
    <div ref={queen} className="home-piece home-piece--queen" data-piece="queen" aria-hidden="true" />
  </>
}
