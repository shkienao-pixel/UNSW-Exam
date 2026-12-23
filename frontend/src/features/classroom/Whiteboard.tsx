'use client'
import { useRef, useState, useEffect, type PointerEvent, type Dispatch, type SetStateAction } from 'react'
import { Eraser, Trash2, Undo2, Redo2, Download } from 'lucide-react'
import { Tool, Dialog } from '@/design/ui'
import { useLang } from '@/lib/i18n'

type Point = [number, number]
export interface Stroke {
  width: number
  color: string
  points: Point[]
}
type Draw = Dispatch<SetStateAction<Stroke[]>>
const inks = ['#1d1d1f', '#0066cb', '#138250', '#c03530', '#8749d6']
const paper = '#ffffff'
function paint(ctx: CanvasRenderingContext2D, stroke: Stroke) {
  ctx.lineWidth = stroke.width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = stroke.color
  ctx.beginPath()
  ctx.moveTo(...stroke.points[0])
  if (stroke.points.length === 1) ctx.lineTo(stroke.points[0][0] + 0.1, stroke.points[0][1])
  else for (let i = 1; i < stroke.points.length; i++) ctx.lineTo(...stroke.points[i])
  ctx.stroke()
}
function coords(e: PointerEvent<HTMLCanvasElement>): Point {
  const target = e.currentTarget
  const bounds = target.getBoundingClientRect()
  return [
    ((e.clientX - bounds.left) * target.width) / bounds.width,
    ((e.clientY - bounds.top) * target.height) / bounds.height,
  ]
}

export function Whiteboard({
  strokes,
  draw,
  onClose,
}: {
  strokes: Stroke[]
  draw: Draw
  onClose: () => void
}) {
  const zh = useLang().lang === 'zh'
  const canvas = useRef<HTMLCanvasElement>(null)
  const progress = useRef<{ id: number; line: Stroke } | null>(null)
  const [color, ink] = useState(inks[0])
  const [width, size] = useState(6)
  const [undo, remember] = useState<Stroke[][]>([])
  const [redo, forget] = useState<Stroke[][]>([])
  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, el.width, el.height)
    strokes.forEach((s) => paint(ctx, s))
  }, [strokes])
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 || progress.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const line = { width: color === paper ? width * 5 : width, color, points: [coords(e)] }
    progress.current = { id: e.pointerId, line }
    paint(e.currentTarget.getContext('2d')!, line)
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (progress.current?.id !== e.pointerId) return
    const { line } = progress.current
    const point = coords(e)
    paint(e.currentTarget.getContext('2d')!, { ...line, points: [line.points.at(-1)!, point] })
    line.points.push(point)
  }
  function commit(value: Stroke[]) {
    remember((prev) => [...prev.slice(-99), strokes])
    forget([])
    draw(value)
  }
  function finish(e: PointerEvent<HTMLCanvasElement>) {
    if (progress.current?.id !== e.pointerId) return
    const { line } = progress.current
    progress.current = null
    commit([...strokes, line])
  }
  function download() {
    const link = document.createElement('a')
    link.download = 'ExamMaster-whiteboard.png'
    link.href = canvas.current!.toDataURL('image/png')
    link.click()
  }
  const colors = zh ? ['黑色', '蓝色', '绿色', '红色', '紫色'] : ['Black', 'Blue', 'Green', 'Red', 'Purple']
  return (
    <Dialog width={1030} title={zh ? '课堂白板' : 'Whiteboard'} onClose={onClose} className="class-board">
      <div className="spread">
        <div className="cluster board-tools">
          {inks.map((v, i) => (
            <button
              className="board-swatch"
              key={v}
              aria-label={colors[i]}
              aria-pressed={color === v}
              style={{ backgroundColor: v }}
              onClick={() => ink(v)}
            />
          ))}
          <Tool
            label={zh ? '橡皮擦' : 'Eraser'}
            aria-pressed={color === paper}
            onClick={() => ink(color === paper ? inks[0] : paper)}
          >
            <Eraser size={18} />
          </Tool>
          <input
            type="range"
            min={2}
            max={24}
            value={width}
            aria-label={zh ? '笔画粗细' : 'Line width'}
            onChange={(e) => size(Number(e.target.value))}
          />
        </div>
        <div className="cluster board-tools">
          <Tool
            label={zh ? '撤销' : 'Undo'}
            disabled={!undo.length}
            onClick={() => {
              forget([...redo, strokes])
              draw(undo.at(-1)!)
              remember(undo.slice(0, -1))
            }}
          >
            <Undo2 size={18} />
          </Tool>
          <Tool
            label={zh ? '重做' : 'Redo'}
            disabled={!redo.length}
            onClick={() => {
              remember([...undo, strokes])
              draw(redo.at(-1)!)
              forget(redo.slice(0, -1))
            }}
          >
            <Redo2 size={18} />
          </Tool>
          <Tool label={zh ? '清空' : 'Clear'} disabled={!strokes.length} onClick={() => commit([])}>
            <Trash2 size={17} />
          </Tool>
          <Tool label={zh ? '保存图片' : 'Save image'} onClick={download}>
            <Download size={17} />
          </Tool>
        </div>
      </div>
      <canvas
        width={1600}
        height={1050}
        ref={canvas}
        aria-label={zh ? '绘图区' : 'Drawing area'}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
      />
      <p className="fine">
        {zh ? '白板保留到退出本次课堂，可随时保存为图片。' : 'Download a copy before leaving this lesson.'}
      </p>
    </Dialog>
  )
}
