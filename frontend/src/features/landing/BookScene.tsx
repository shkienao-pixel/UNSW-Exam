'use client'

import Image from 'next/image'
import { useEffect, useId, useRef } from 'react'
import { useLang } from '@/lib/i18n'

// Control points follow the top sheet in open-book.svg. At both ends of a turn
// the surface sits flush with that sheet. The spine stays fixed while the tip curls.
function bezier(u: number, a: number, b: number, c: number, d: number) {
  const v = 1 - u
  return a * v * v * v + 3 * b * v * v * u + 3 * c * v * u * u + d * u * u * u
}
function sheet(progress: number, side: number) {
  let d = ''
  const arc = Math.sin(progress * Math.PI)
  const point = (u: number, front: boolean) => {
    const turn = Math.PI * progress + arc * (0.68 * (1 - u) + (front ? 0 : 0.13))
    const width = front ? bezier(u, 0, 48, 249, 414) : bezier(u, 0, 60, 124, 284)
    const height = front ? bezier(u, 498, 269, 178, 187) : bezier(u, 334, 110, 57, 67)
    const x = 720 + side * width * Math.cos(turn)
    const y = height - arc * u * (front ? 86 : 32) - Math.sin(turn) * u * (1 - u) * 40
    return x.toFixed(1) + ' ' + y.toFixed(1)
  }
  const steps = 25
  for (let i = 0; i <= steps; i++) d += (i === 0 ? 'M' : 'L') + point(i / steps, true)
  for (let i = steps; i >= 0; i--) d += 'L' + point(i / steps, false)
  return d + 'Z'
}

export function BookScene({ intro }: { intro: boolean }) {
  const zh = useLang().lang === 'zh'
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const stage = useRef<HTMLDivElement>(null)
  const pages = useRef<SVGSVGElement>(null)
  const start = useRef<(side: number) => void>(() => {})
  useEffect(() => {
    const surface = stage.current
    const svg = pages.current
    if (!surface || !svg) return
    const turn = Array.from(svg.querySelectorAll('path'))
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let sequence = 0
    function cancel() {
      cancelAnimationFrame(frame)
      frame = 0
      for (const page of turn) page.style.opacity = '0'
    }
    function move(side: number) {
      if (reduce.matches || frame || document.hidden) return
      const begin = performance.now()
      const duration = 920
      const interval = 128
      const animate = (time: number) => {
        const elapsed = time - begin
        turn.forEach((page, i) => {
          const t = Math.max(0, Math.min(1, (elapsed - i * interval) / duration))
          const p = t * t * (3 - 2 * t)
          const right = side * Math.cos(p * Math.PI) > 0
          page.setAttribute('d', sheet(p, side))
          page.setAttribute('fill', 'url(#' + id + (right ? 'violet' : 'sky') + ')')
          page.style.opacity = String(Math.min(1, 9 * t, 9 * (1 - t)))
        })
        frame = elapsed < duration + (turn.length - 1) * interval ? requestAnimationFrame(animate) : 0
      }
      frame = requestAnimationFrame(animate)
    }
    start.current = move
    const timer = window.setTimeout(() => move(1), 760)
    function pointer(e: PointerEvent) {
      if (!surface || reduce.matches || e.pointerType !== 'mouse') return
      const box = surface.getBoundingClientRect()
      const x = (e.clientX - box.left) / box.width - 0.5
      const y = (e.clientY - box.top) / box.height - 0.5
      surface.style.setProperty('--yaw', x * 13 + 'deg')
      surface.style.setProperty('--tilt', y * -13 + 'deg')
      const region = x > 0.12 ? 1 : x < -0.12 ? -1 : 0
      if (region && region !== sequence) move(region)
      sequence = region
    }
    function reset() {
      sequence = 0
      surface?.style.removeProperty('--yaw')
      surface?.style.removeProperty('--tilt')
    }
    function motion() {
      if (reduce.matches) {
        cancel()
        reset()
      }
    }
    function visibility() {
      if (document.hidden) cancel()
    }
    reduce.addEventListener('change', motion)
    document.addEventListener('visibilitychange', visibility)
    surface.addEventListener('pointermove', pointer)
    surface.addEventListener('pointerleave', reset)
    return () => {
      window.clearTimeout(timer)
      reduce.removeEventListener('change', motion)
      document.removeEventListener('visibilitychange', visibility)
      surface.removeEventListener('pointermove', pointer)
      surface.removeEventListener('pointerleave', reset)
      cancel()
    }
  }, [id])
  return (
    <div className="book-scene" ref={stage}>
      <div className="book-stage">
        <Image alt="" src="/open-book.svg" unoptimized width={1440} height={670} priority draggable={false} />
        <svg ref={pages} className="book-pages" viewBox="0 0 1440 670" aria-hidden="true" fill="none">
          <defs>
            <linearGradient id={id + 'sky'} x1="95%" y1="91%" x2="23%" y2="12%">
              <stop stopColor="#1347ea" />
              <stop offset=".4" stopColor="#399ffd" />
              <stop offset=".8" stopColor="#d4ffff" />
              <stop offset="1" stopColor="#7fe6ff" />
            </linearGradient>
            <linearGradient id={id + 'violet'} x1="2%" y1="94%" x2="78%" y2="8%">
              <stop stopColor="#3730df" />
              <stop offset=".56" stopColor="#9088fc" />
              <stop offset=".82" stopColor="#e6f3ff" />
              <stop offset="1" stopColor="#b6c7ff" />
            </linearGradient>
          </defs>
          {[0, 1, 2].map((n) => (
            <path key={n} opacity="0" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round" />
          ))}
        </svg>
      </div>
      {!intro && (
        <a
          className="book-link"
          href="#study"
          aria-label={zh ? '翻页，试一张双语闪卡' : 'Turn the page to try a bilingual flashcard'}
          onPointerDown={() => start.current(1)}
          onClick={(e) => {
            const sample = document.getElementById('study')
            if (!sample) return
            e.preventDefault()
            const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
            start.current(1)
            const target =
              window.innerWidth < 741 ? (sample.querySelector('.sample-stack') ?? sample) : sample
            target.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth', block: 'center' })
            sample.querySelector<HTMLButtonElement>('.sample-question')?.focus({ preventScroll: true })
          }}
        />
      )}
    </div>
  )
}
