'use client'

import React, { useState, useRef, useEffect, useCallback } from 'react'
import { TbPencil, TbEraser, TbLine, TbRectangle, TbCircle, TbColorPicker, TbHandMove, TbArrowBackUp, TbArrowForwardUp, TbZoomIn, TbZoomOut, TbDownload, TbTrash, TbBucketDroplet } from 'react-icons/tb'
import { HiOutlinePaintBrush } from 'react-icons/hi2'
import { BiSwapVertical } from 'react-icons/bi'
import { Slider } from '@/components/ui/slider'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type Tool = 'brush' | 'pencil' | 'eraser' | 'line' | 'rectangle' | 'circle' | 'fill' | 'eyedropper' | 'pan'
type ShapeMode = 'stroke' | 'fill'
type ExportFormat = 'png' | 'jpg'

interface ToolDef {
  id: Tool
  label: string
  shortcut: string
  icon: React.ReactNode
}

// ---------------------------------------------------------------------------
// Color conversion utilities
// ---------------------------------------------------------------------------
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace('#', '')
  return {
    r: parseInt(h.substring(0, 2), 16) || 0,
    g: parseInt(h.substring(2, 4), 16) || 0,
    b: parseInt(h.substring(4, 6), 16) || 0,
  }
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  return '#' + [clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, '0')).join('')
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const s1 = s / 100
  const l1 = l / 100
  const c = (1 - Math.abs(2 * l1 - 1)) * s1
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l1 - c / 2
  let r = 0, g = 0, b = 0
  if (h < 60) { r = c; g = x; b = 0 }
  else if (h < 120) { r = x; g = c; b = 0 }
  else if (h < 180) { r = 0; g = c; b = x }
  else if (h < 240) { r = 0; g = x; b = c }
  else if (h < 300) { r = x; g = 0; b = c }
  else { r = c; g = 0; b = x }
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) }
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const r1 = r / 255, g1 = g / 255, b1 = b / 255
  const max = Math.max(r1, g1, b1), min = Math.min(r1, g1, b1)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l: l * 100 }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === r1) h = ((g1 - b1) / d + (g1 < b1 ? 6 : 0)) * 60
  else if (max === g1) h = ((b1 - r1) / d + 2) * 60
  else h = ((r1 - g1) / d + 4) * 60
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) }
}

// ---------------------------------------------------------------------------
// Preset colors
// ---------------------------------------------------------------------------
const PRESET_COLORS = [
  '#000000', '#333333', '#666666', '#999999', '#CCCCCC', '#FFFFFF',
  '#FF0000', '#FF6600', '#FFCC00', '#FFFF00', '#99FF00', '#00FF00',
  '#00FF99', '#00FFFF', '#0099FF', '#0000FF', '#6600FF', '#CC00FF',
  '#FF0099', '#FF6666', '#FFCC66', '#99FF66', '#66FFCC', '#66CCFF',
  '#9966FF', '#FF66CC', '#993300', '#006600', '#003366', '#330066',
]

const MAX_HISTORY = 30

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------
const TOOLS: ToolDef[] = [
  { id: 'brush', label: 'Brush', shortcut: 'B', icon: <HiOutlinePaintBrush size={20} /> },
  { id: 'pencil', label: 'Pencil', shortcut: 'P', icon: <TbPencil size={20} /> },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: <TbEraser size={20} /> },
  { id: 'line', label: 'Line', shortcut: 'L', icon: <TbLine size={20} /> },
  { id: 'rectangle', label: 'Rectangle', shortcut: 'R', icon: <TbRectangle size={20} /> },
  { id: 'circle', label: 'Circle', shortcut: 'C', icon: <TbCircle size={20} /> },
  { id: 'fill', label: 'Fill Bucket', shortcut: 'G', icon: <TbBucketDroplet size={20} /> },
  { id: 'eyedropper', label: 'Eyedropper', shortcut: 'I', icon: <TbColorPicker size={20} /> },
  { id: 'pan', label: 'Pan', shortcut: 'H', icon: <TbHandMove size={20} /> },
]

// ---------------------------------------------------------------------------
// Flood Fill (BFS)
// ---------------------------------------------------------------------------
function floodFill(ctx: CanvasRenderingContext2D, startX: number, startY: number, fillColor: { r: number; g: number; b: number }, tolerance: number = 30) {
  const w = ctx.canvas.width
  const h = ctx.canvas.height
  const imageData = ctx.getImageData(0, 0, w, h)
  const data = imageData.data
  const sx = Math.round(startX)
  const sy = Math.round(startY)
  if (sx < 0 || sx >= w || sy < 0 || sy >= h) return
  const startIdx = (sy * w + sx) * 4
  const targetR = data[startIdx]
  const targetG = data[startIdx + 1]
  const targetB = data[startIdx + 2]
  const targetA = data[startIdx + 3]
  if (Math.abs(targetR - fillColor.r) < 3 && Math.abs(targetG - fillColor.g) < 3 && Math.abs(targetB - fillColor.b) < 3 && targetA > 250) return
  const matches = (idx: number) => {
    return Math.abs(data[idx] - targetR) <= tolerance && Math.abs(data[idx + 1] - targetG) <= tolerance && Math.abs(data[idx + 2] - targetB) <= tolerance && Math.abs(data[idx + 3] - targetA) <= tolerance
  }
  const visited = new Uint8Array(w * h)
  const queue: number[] = [sx, sy]
  visited[sy * w + sx] = 1
  while (queue.length > 0) {
    const cy = queue.pop()!
    const cx = queue.pop()!
    const idx = (cy * w + cx) * 4
    data[idx] = fillColor.r
    data[idx + 1] = fillColor.g
    data[idx + 2] = fillColor.b
    data[idx + 3] = 255
    const neighbors = [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]
    for (const [nx, ny] of neighbors) {
      if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
        const nKey = ny * w + nx
        if (!visited[nKey]) {
          visited[nKey] = 1
          const nIdx = nKey * 4
          if (matches(nIdx)) {
            queue.push(nx, ny)
          }
        }
      }
    }
  }
  ctx.putImageData(imageData, 0, 0)
}

// ---------------------------------------------------------------------------
// Draw checkered background pattern on a canvas
// ---------------------------------------------------------------------------
function drawCheckerboard(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const size = 10
  for (let y = 0; y < h; y += size) {
    for (let x = 0; x < w; x += size) {
      const isEven = ((x / size) + (y / size)) % 2 === 0
      ctx.fillStyle = isEven ? '#FFFFFF' : '#E8E8E8'
      ctx.fillRect(x, y, size, size)
    }
  }
}

// ---------------------------------------------------------------------------
// HSL Picker component (inline)
// ---------------------------------------------------------------------------
function HslPicker({ hue, saturation, lightness, onHueChange, onSLChange }: {
  hue: number
  saturation: number
  lightness: number
  onHueChange: (h: number) => void
  onSLChange: (s: number, l: number) => void
}) {
  const hueBarRef = useRef<HTMLCanvasElement>(null)
  const slBoxRef = useRef<HTMLCanvasElement>(null)
  const isDraggingHue = useRef(false)
  const isDraggingSL = useRef(false)

  // draw hue bar
  useEffect(() => {
    const canvas = hueBarRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const w = canvas.width
    const h = canvas.height
    for (let y = 0; y < h; y++) {
      const hueVal = (y / h) * 360
      const rgb = hslToRgb(hueVal, 100, 50)
      ctx.fillStyle = rgbToHex(rgb.r, rgb.g, rgb.b)
      ctx.fillRect(0, y, w, 1)
    }
  }, [])

  // draw SL box
  useEffect(() => {
    const canvas = slBoxRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const w = canvas.width
    const h = canvas.height
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        const s = (x / w) * 100
        const l = 100 - (y / h) * 100
        const rgb = hslToRgb(hue, s, l)
        ctx.fillStyle = rgbToHex(rgb.r, rgb.g, rgb.b)
        ctx.fillRect(x, y, 1, 1)
      }
    }
  }, [hue])

  const handleHueInteraction = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = hueBarRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top))
    onHueChange(Math.round((y / rect.height) * 360))
  }, [onHueChange])

  const handleSLInteraction = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = slBoxRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left))
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top))
    const s = Math.round((x / rect.width) * 100)
    const l = Math.round(100 - (y / rect.height) * 100)
    onSLChange(s, l)
  }, [onSLChange])

  return (
    <div className="flex gap-2">
      <div className="relative flex-1" style={{ height: 160 }}>
        <canvas
          ref={slBoxRef}
          width={160}
          height={160}
          className="w-full h-full cursor-crosshair border-2 border-black"
          style={{ imageRendering: 'pixelated' }}
          onMouseDown={(e) => { isDraggingSL.current = true; handleSLInteraction(e) }}
          onMouseMove={(e) => { if (isDraggingSL.current) handleSLInteraction(e) }}
          onMouseUp={() => { isDraggingSL.current = false }}
          onMouseLeave={() => { isDraggingSL.current = false }}
        />
        <div
          className="absolute w-3 h-3 border-2 border-white pointer-events-none"
          style={{
            left: `${saturation}%`,
            top: `${100 - lightness}%`,
            transform: 'translate(-50%, -50%)',
            boxShadow: '0 0 0 1px black',
          }}
        />
      </div>
      <div className="relative" style={{ width: 24, height: 160 }}>
        <canvas
          ref={hueBarRef}
          width={24}
          height={160}
          className="w-full h-full cursor-pointer border-2 border-black"
          onMouseDown={(e) => { isDraggingHue.current = true; handleHueInteraction(e) }}
          onMouseMove={(e) => { if (isDraggingHue.current) handleHueInteraction(e) }}
          onMouseUp={() => { isDraggingHue.current = false }}
          onMouseLeave={() => { isDraggingHue.current = false }}
        />
        <div
          className="absolute left-0 w-full h-1 bg-white pointer-events-none"
          style={{
            top: `${(hue / 360) * 100}%`,
            transform: 'translateY(-50%)',
            boxShadow: '0 0 0 1px black',
          }}
        />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main Page Component
// ---------------------------------------------------------------------------
export default function Page() {
  // -- State ----------------------------------------------------------------
  const [activeTool, setActiveTool] = useState<Tool>('brush')
  const [brushSize, setBrushSize] = useState(8)
  const [opacity, setOpacity] = useState(100)
  const [foregroundColor, setForegroundColor] = useState('#000000')
  const [backgroundColor, setBackgroundColor] = useState('#FFFFFF')
  const [zoom, setZoom] = useState(100)
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 })
  const [recentColors, setRecentColors] = useState<string[]>([])
  const [shapeMode, setShapeMode] = useState<ShapeMode>('stroke')
  const [isColorPanelOpen, setIsColorPanelOpen] = useState(true)
  const [hasDrawn, setHasDrawn] = useState(false)
  const [showExportDialog, setShowExportDialog] = useState(false)
  const [showClearDialog, setShowClearDialog] = useState(false)
  const [exportFormat, setExportFormat] = useState<ExportFormat>('png')
  const [exportQuality, setExportQuality] = useState(90)
  const [exportFilename, setExportFilename] = useState('artboard-export')
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)

  // HSL state for color picker
  const [pickerHue, setPickerHue] = useState(0)
  const [pickerSaturation, setPickerSaturation] = useState(0)
  const [pickerLightness, setPickerLightness] = useState(0)

  // hex/rgb inputs
  const [hexInput, setHexInput] = useState('#000000')
  const [rgbR, setRgbR] = useState(0)
  const [rgbG, setRgbG] = useState(0)
  const [rgbB, setRgbB] = useState(0)

  // cursor position for brush size indicator
  const [cursorPos, setCursorPos] = useState({ x: 0, y: 0 })
  const [showCursor, setShowCursor] = useState(false)

  // -- Refs -----------------------------------------------------------------
  const mainCanvasRef = useRef<HTMLCanvasElement>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null)
  const checkerCanvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const mainCtxRef = useRef<CanvasRenderingContext2D | null>(null)
  const overlayCtxRef = useRef<CanvasRenderingContext2D | null>(null)

  const isDrawingRef = useRef(false)
  const lastXRef = useRef(0)
  const lastYRef = useRef(0)
  const startXRef = useRef(0)
  const startYRef = useRef(0)
  const spaceDownRef = useRef(false)
  const isPanningRef = useRef(false)
  const panStartRef = useRef({ x: 0, y: 0 })
  const panOffsetStartRef = useRef({ x: 0, y: 0 })

  const historyRef = useRef<ImageData[]>([])
  const historyIndexRef = useRef(-1)

  const canvasSizeRef = useRef({ w: 1200, h: 800 })

  const activeToolRef = useRef(activeTool)
  activeToolRef.current = activeTool
  const brushSizeRef = useRef(brushSize)
  brushSizeRef.current = brushSize
  const opacityRef = useRef(opacity)
  opacityRef.current = opacity
  const foregroundColorRef = useRef(foregroundColor)
  foregroundColorRef.current = foregroundColor
  const shapeModeRef = useRef(shapeMode)
  shapeModeRef.current = shapeMode
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const panOffsetRef = useRef(panOffset)
  panOffsetRef.current = panOffset

  // -- Sync color state to picker -------------------------------------------
  const syncColorToInputs = useCallback((hex: string) => {
    setHexInput(hex)
    const rgb = hexToRgb(hex)
    setRgbR(rgb.r)
    setRgbG(rgb.g)
    setRgbB(rgb.b)
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b)
    setPickerHue(hsl.h)
    setPickerSaturation(hsl.s)
    setPickerLightness(hsl.l)
  }, [])

  // -- Set foreground color and update all inputs ---------------------------
  const setFgColor = useCallback((hex: string) => {
    setForegroundColor(hex)
    syncColorToInputs(hex)
    setRecentColors(prev => {
      const filtered = prev.filter(c => c !== hex)
      return [hex, ...filtered].slice(0, 12)
    })
  }, [syncColorToInputs])

  // -- Canvas initialization ------------------------------------------------
  useEffect(() => {
    const mainCanvas = mainCanvasRef.current
    const overlayCanvas = overlayCanvasRef.current
    const checkerCanvas = checkerCanvasRef.current
    if (!mainCanvas || !overlayCanvas || !checkerCanvas) return

    const w = canvasSizeRef.current.w
    const h = canvasSizeRef.current.h

    mainCanvas.width = w
    mainCanvas.height = h
    overlayCanvas.width = w
    overlayCanvas.height = h
    checkerCanvas.width = w
    checkerCanvas.height = h

    const mainCtx = mainCanvas.getContext('2d', { willReadFrequently: true })
    const overlayCtx = overlayCanvas.getContext('2d')
    const checkerCtx = checkerCanvas.getContext('2d')

    if (!mainCtx || !overlayCtx || !checkerCtx) return

    mainCtxRef.current = mainCtx
    overlayCtxRef.current = overlayCtx

    // Fill main canvas with white
    mainCtx.fillStyle = '#FFFFFF'
    mainCtx.fillRect(0, 0, w, h)

    // Draw checkerboard
    drawCheckerboard(checkerCtx, w, h)

    // Save initial state
    saveToHistory()
  }, [])

  // -- History management ---------------------------------------------------
  const saveToHistory = useCallback(() => {
    const ctx = mainCtxRef.current
    if (!ctx) return
    const w = canvasSizeRef.current.w
    const h = canvasSizeRef.current.h
    const imageData = ctx.getImageData(0, 0, w, h)

    // Remove any future states if we performed undo then drew something
    const newHistory = historyRef.current.slice(0, historyIndexRef.current + 1)
    newHistory.push(imageData)

    // Limit history
    if (newHistory.length > MAX_HISTORY) {
      newHistory.shift()
    }

    historyRef.current = newHistory
    historyIndexRef.current = newHistory.length - 1

    setCanUndo(historyIndexRef.current > 0)
    setCanRedo(false)
  }, [])

  const undo = useCallback(() => {
    if (historyIndexRef.current <= 0) return
    const ctx = mainCtxRef.current
    if (!ctx) return
    historyIndexRef.current -= 1
    const imageData = historyRef.current[historyIndexRef.current]
    if (imageData) {
      ctx.putImageData(imageData, 0, 0)
    }
    setCanUndo(historyIndexRef.current > 0)
    setCanRedo(historyIndexRef.current < historyRef.current.length - 1)
  }, [])

  const redo = useCallback(() => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return
    const ctx = mainCtxRef.current
    if (!ctx) return
    historyIndexRef.current += 1
    const imageData = historyRef.current[historyIndexRef.current]
    if (imageData) {
      ctx.putImageData(imageData, 0, 0)
    }
    setCanUndo(historyIndexRef.current > 0)
    setCanRedo(historyIndexRef.current < historyRef.current.length - 1)
  }, [])

  // -- Get canvas coordinates from mouse event ------------------------------
  const getCanvasCoords = useCallback((e: React.MouseEvent | MouseEvent): { x: number; y: number } => {
    const canvas = mainCanvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    }
  }, [])

  // -- Drawing functions ----------------------------------------------------
  const startDraw = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = getCanvasCoords(e)
    const tool = activeToolRef.current
    const ctx = mainCtxRef.current
    const overlayCtx = overlayCtxRef.current
    if (!ctx || !overlayCtx) return

    // Pan mode
    if (spaceDownRef.current || tool === 'pan') {
      isPanningRef.current = true
      panStartRef.current = { x: e.clientX, y: e.clientY }
      panOffsetStartRef.current = { ...panOffsetRef.current }
      return
    }

    // Eyedropper
    if (tool === 'eyedropper') {
      const pixel = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data
      const hex = rgbToHex(pixel[0], pixel[1], pixel[2])
      setFgColor(hex)
      return
    }

    // Fill bucket
    if (tool === 'fill') {
      const rgb = hexToRgb(foregroundColorRef.current)
      floodFill(ctx, x, y, rgb)
      setHasDrawn(true)
      saveToHistory()
      return
    }

    isDrawingRef.current = true
    lastXRef.current = x
    lastYRef.current = y
    startXRef.current = x
    startYRef.current = y
    setHasDrawn(true)

    if (tool === 'brush' || tool === 'pencil' || tool === 'eraser') {
      ctx.beginPath()
      ctx.moveTo(x, y)
      if (tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out'
      } else {
        ctx.globalCompositeOperation = 'source-over'
      }
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = foregroundColorRef.current
      ctx.lineWidth = tool === 'pencil' ? 2 : brushSizeRef.current
      ctx.globalAlpha = tool === 'pencil' ? 1 : opacityRef.current / 100

      // Draw a dot for a single click
      ctx.lineTo(x + 0.1, y + 0.1)
      ctx.stroke()
    }
  }, [getCanvasCoords, setFgColor, saveToHistory])

  const draw = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = getCanvasCoords(e)

    // Update cursor position
    setCursorPos({ x: e.clientX, y: e.clientY })

    // Panning
    if (isPanningRef.current) {
      const dx = e.clientX - panStartRef.current.x
      const dy = e.clientY - panStartRef.current.y
      setPanOffset({
        x: panOffsetStartRef.current.x + dx,
        y: panOffsetStartRef.current.y + dy,
      })
      return
    }

    if (!isDrawingRef.current) return
    const tool = activeToolRef.current
    const ctx = mainCtxRef.current
    const overlayCtx = overlayCtxRef.current
    if (!ctx || !overlayCtx) return

    if (tool === 'brush' || tool === 'pencil' || tool === 'eraser') {
      ctx.lineTo(x, y)
      ctx.stroke()
      lastXRef.current = x
      lastYRef.current = y
    } else if (tool === 'line' || tool === 'rectangle' || tool === 'circle') {
      // Draw preview on overlay
      const w = canvasSizeRef.current.w
      const h = canvasSizeRef.current.h
      overlayCtx.clearRect(0, 0, w, h)
      overlayCtx.strokeStyle = foregroundColorRef.current
      overlayCtx.fillStyle = foregroundColorRef.current
      overlayCtx.lineWidth = brushSizeRef.current
      overlayCtx.lineCap = 'round'
      overlayCtx.lineJoin = 'round'
      overlayCtx.globalAlpha = opacityRef.current / 100

      const sx = startXRef.current
      const sy = startYRef.current

      if (tool === 'line') {
        overlayCtx.beginPath()
        overlayCtx.moveTo(sx, sy)
        overlayCtx.lineTo(x, y)
        overlayCtx.stroke()
      } else if (tool === 'rectangle') {
        const rw = x - sx
        const rh = y - sy
        if (shapeModeRef.current === 'fill') {
          overlayCtx.fillRect(sx, sy, rw, rh)
        } else {
          overlayCtx.strokeRect(sx, sy, rw, rh)
        }
      } else if (tool === 'circle') {
        const rx = Math.abs(x - sx) / 2
        const ry = Math.abs(y - sy) / 2
        const cx = (sx + x) / 2
        const cy = (sy + y) / 2
        overlayCtx.beginPath()
        overlayCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
        if (shapeModeRef.current === 'fill') {
          overlayCtx.fill()
        } else {
          overlayCtx.stroke()
        }
      }
      overlayCtx.globalAlpha = 1
    }
  }, [getCanvasCoords])

  const endDraw = useCallback(() => {
    if (isPanningRef.current) {
      isPanningRef.current = false
      return
    }

    if (!isDrawingRef.current) return
    isDrawingRef.current = false

    const tool = activeToolRef.current
    const ctx = mainCtxRef.current
    const overlayCtx = overlayCtxRef.current
    if (!ctx || !overlayCtx) return

    // Merge overlay into main canvas for shape tools
    if (tool === 'line' || tool === 'rectangle' || tool === 'circle') {
      const overlay = overlayCanvasRef.current
      if (overlay) {
        ctx.globalAlpha = 1
        ctx.globalCompositeOperation = 'source-over'
        ctx.drawImage(overlay, 0, 0)
        overlayCtx.clearRect(0, 0, canvasSizeRef.current.w, canvasSizeRef.current.h)
      }
    }

    // Reset composite operation
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1

    saveToHistory()
  }, [saveToHistory])

  // -- Zoom functions -------------------------------------------------------
  const zoomIn = useCallback(() => {
    setZoom(prev => Math.min(500, prev + 25))
  }, [])

  const zoomOut = useCallback(() => {
    setZoom(prev => Math.max(10, prev - 25))
  }, [])

  // -- Clear canvas ---------------------------------------------------------
  const clearCanvas = useCallback(() => {
    const ctx = mainCtxRef.current
    if (!ctx) return
    const w = canvasSizeRef.current.w
    const h = canvasSizeRef.current.h
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, w, h)
    setHasDrawn(false)
    saveToHistory()
    setShowClearDialog(false)
  }, [saveToHistory])

  // -- Export ---------------------------------------------------------------
  const handleExport = useCallback(() => {
    const canvas = mainCanvasRef.current
    if (!canvas) return
    const mimeType = exportFormat === 'jpg' ? 'image/jpeg' : 'image/png'
    const quality = exportFormat === 'jpg' ? exportQuality / 100 : undefined
    canvas.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${exportFilename}.${exportFormat === 'jpg' ? 'jpg' : 'png'}`
      a.click()
      URL.revokeObjectURL(url)
    }, mimeType, quality)
    setShowExportDialog(false)
  }, [exportFormat, exportQuality, exportFilename])

  // -- Keyboard shortcuts ---------------------------------------------------
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't capture if typing in an input
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return

      if (e.code === 'Space') {
        e.preventDefault()
        spaceDownRef.current = true
      }
      if (e.key === 'b' || e.key === 'B') setActiveTool('brush')
      if (e.key === 'e') setActiveTool('eraser')
      if (e.key === 'p') setActiveTool('pencil')
      if (e.key === 'l') setActiveTool('line')
      if (e.key === 'r') setActiveTool('rectangle')
      if (e.key === 'c') setActiveTool('circle')
      if (e.key === 'g') setActiveTool('fill')
      if (e.key === 'i') setActiveTool('eyedropper')
      if (e.key === 'h') setActiveTool('pan')
      if (e.key === '[') setBrushSize(prev => Math.max(1, prev - 5))
      if (e.key === ']') setBrushSize(prev => Math.min(100, prev + 5))
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'z') {
        e.preventDefault()
        redo()
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
        e.preventDefault()
        undo()
      }
    }
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDownRef.current = false
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
    }
  }, [undo, redo])

  // -- Scroll wheel zoom ----------------------------------------------------
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault()
      const delta = e.deltaY > 0 ? -10 : 10
      setZoom(prev => Math.max(10, Math.min(500, prev + delta)))
    }
    container.addEventListener('wheel', handleWheel, { passive: false })
    return () => container.removeEventListener('wheel', handleWheel)
  }, [])

  // -- Update picker when foreground color changes --------------------------
  useEffect(() => {
    syncColorToInputs(foregroundColor)
  }, [foregroundColor, syncColorToInputs])

  // -- Picker HSL changes -> update foreground color ------------------------
  const handlePickerHueChange = useCallback((h: number) => {
    setPickerHue(h)
    const rgb = hslToRgb(h, pickerSaturation, pickerLightness)
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b)
    setForegroundColor(hex)
    setHexInput(hex)
    setRgbR(rgb.r)
    setRgbG(rgb.g)
    setRgbB(rgb.b)
  }, [pickerSaturation, pickerLightness])

  const handlePickerSLChange = useCallback((s: number, l: number) => {
    setPickerSaturation(s)
    setPickerLightness(l)
    const rgb = hslToRgb(pickerHue, s, l)
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b)
    setForegroundColor(hex)
    setHexInput(hex)
    setRgbR(rgb.r)
    setRgbG(rgb.g)
    setRgbB(rgb.b)
  }, [pickerHue])

  // -- Handle hex input change -----------------------------------------------
  const handleHexInputChange = useCallback((val: string) => {
    setHexInput(val)
    if (/^#[0-9A-Fa-f]{6}$/.test(val)) {
      setFgColor(val)
    }
  }, [setFgColor])

  // -- Handle RGB input changes -----------------------------------------------
  const handleRgbChange = useCallback((channel: 'r' | 'g' | 'b', value: number) => {
    const clamped = Math.max(0, Math.min(255, value || 0))
    let r = rgbR, g = rgbG, b = rgbB
    if (channel === 'r') { r = clamped; setRgbR(clamped) }
    if (channel === 'g') { g = clamped; setRgbG(clamped) }
    if (channel === 'b') { b = clamped; setRgbB(clamped) }
    const hex = rgbToHex(r, g, b)
    setFgColor(hex)
  }, [rgbR, rgbG, rgbB, setFgColor])

  // -- Swap foreground/background -------------------------------------------
  const swapColors = useCallback(() => {
    const fg = foregroundColor
    const bg = backgroundColor
    setForegroundColor(bg)
    setBackgroundColor(fg)
    syncColorToInputs(bg)
  }, [foregroundColor, backgroundColor, syncColorToInputs])

  // -- Cursor style for canvas -----------------------------------------------
  const getCursorClass = useCallback((): string => {
    if (spaceDownRef.current) return 'cursor-grab'
    switch (activeTool) {
      case 'brush':
      case 'eraser':
        return 'cursor-none'
      case 'pencil':
      case 'line':
      case 'rectangle':
      case 'circle':
      case 'fill':
      case 'eyedropper':
        return 'cursor-crosshair'
      case 'pan':
        return 'cursor-grab'
      default:
        return 'cursor-default'
    }
  }, [activeTool])

  // -- Should show brush cursor ---------------------------------------------
  const showBrushCursor = activeTool === 'brush' || activeTool === 'eraser'

  // -- Touch events ---------------------------------------------------------
  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLCanvasElement>) => {
    e.preventDefault()
    const touch = e.touches[0]
    if (!touch) return
    const mouseEvent = { clientX: touch.clientX, clientY: touch.clientY, target: e.target } as unknown as React.MouseEvent<HTMLCanvasElement>
    startDraw(mouseEvent)
  }, [startDraw])

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLCanvasElement>) => {
    e.preventDefault()
    const touch = e.touches[0]
    if (!touch) return
    const mouseEvent = { clientX: touch.clientX, clientY: touch.clientY, target: e.target } as unknown as React.MouseEvent<HTMLCanvasElement>
    draw(mouseEvent)
  }, [draw])

  const handleTouchEnd = useCallback(() => {
    endDraw()
  }, [endDraw])

  // -- Render ---------------------------------------------------------------
  const isShapeTool = activeTool === 'line' || activeTool === 'rectangle' || activeTool === 'circle'
  const showSizeControl = activeTool === 'brush' || activeTool === 'eraser' || isShapeTool
  const showOpacityControl = activeTool === 'brush' || isShapeTool
  const showShapeModeControl = activeTool === 'rectangle' || activeTool === 'circle'

  return (
    <TooltipProvider delayDuration={300}>
      <div className="h-screen w-screen flex flex-col bg-white text-black font-sans overflow-hidden select-none">
        {/* ================================================================ */}
        {/* TOP BAR                                                          */}
        {/* ================================================================ */}
        <div className="h-12 flex items-center border-b-2 border-black bg-white px-2 gap-1 shrink-0">
          {/* App Title */}
          <div className="flex items-center gap-2 pr-3 border-r-2 border-black mr-1">
            <span className="text-sm font-bold tracking-tight uppercase" style={{ color: '#FF0000' }}>ArtBoard</span>
          </div>

          {/* Undo / Redo */}
          <Tooltip>
            <TooltipTrigger asChild>
              <button onClick={undo} disabled={!canUndo} className={cn("w-8 h-8 flex items-center justify-center border-2 border-black", canUndo ? "hover:bg-gray-100 active:bg-gray-200" : "opacity-30 cursor-not-allowed")} style={{ borderRadius: 0 }}>
                <TbArrowBackUp size={16} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="border-2 border-black" style={{ borderRadius: 0 }}><p className="text-xs">Undo (Ctrl+Z)</p></TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button onClick={redo} disabled={!canRedo} className={cn("w-8 h-8 flex items-center justify-center border-2 border-black", canRedo ? "hover:bg-gray-100 active:bg-gray-200" : "opacity-30 cursor-not-allowed")} style={{ borderRadius: 0 }}>
                <TbArrowForwardUp size={16} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="border-2 border-black" style={{ borderRadius: 0 }}><p className="text-xs">Redo (Ctrl+Shift+Z)</p></TooltipContent>
          </Tooltip>

          <div className="w-px h-6 bg-black mx-1" />

          {/* Brush Size */}
          {showSizeControl && (
            <div className="flex items-center gap-2 px-2">
              <Label className="text-xs font-medium whitespace-nowrap">Size</Label>
              <Slider
                value={[brushSize]}
                onValueChange={(v) => setBrushSize(v[0])}
                min={1}
                max={100}
                step={1}
                className="w-24"
              />
              <span className="text-xs font-bold w-7 text-right tabular-nums">{brushSize}</span>
            </div>
          )}

          {/* Opacity */}
          {showOpacityControl && (
            <div className="flex items-center gap-2 px-2">
              <Label className="text-xs font-medium whitespace-nowrap">Opacity</Label>
              <Slider
                value={[opacity]}
                onValueChange={(v) => setOpacity(v[0])}
                min={1}
                max={100}
                step={1}
                className="w-20"
              />
              <span className="text-xs font-bold w-8 text-right tabular-nums">{opacity}%</span>
            </div>
          )}

          {/* Shape Mode */}
          {showShapeModeControl && (
            <div className="flex items-center gap-1 px-2">
              <button onClick={() => setShapeMode('stroke')} className={cn("px-2 h-7 text-xs font-medium border-2 border-black", shapeMode === 'stroke' ? 'bg-black text-white' : 'bg-white text-black hover:bg-gray-100')} style={{ borderRadius: 0 }}>Stroke</button>
              <button onClick={() => setShapeMode('fill')} className={cn("px-2 h-7 text-xs font-medium border-2 border-black", shapeMode === 'fill' ? 'bg-black text-white' : 'bg-white text-black hover:bg-gray-100')} style={{ borderRadius: 0 }}>Fill</button>
            </div>
          )}

          <div className="flex-1" />

          {/* Zoom Controls */}
          <div className="flex items-center gap-0">
            <Tooltip>
              <TooltipTrigger asChild>
                <button onClick={zoomOut} className="w-8 h-8 flex items-center justify-center border-2 border-black hover:bg-gray-100 active:bg-gray-200" style={{ borderRadius: 0 }}>
                  <TbZoomOut size={16} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="border-2 border-black" style={{ borderRadius: 0 }}><p className="text-xs">Zoom Out</p></TooltipContent>
            </Tooltip>
            <div className="h-8 px-2 flex items-center justify-center border-y-2 border-black text-xs font-bold tabular-nums min-w-[52px]">{zoom}%</div>
            <Tooltip>
              <TooltipTrigger asChild>
                <button onClick={zoomIn} className="w-8 h-8 flex items-center justify-center border-2 border-black hover:bg-gray-100 active:bg-gray-200" style={{ borderRadius: 0 }}>
                  <TbZoomIn size={16} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="border-2 border-black" style={{ borderRadius: 0 }}><p className="text-xs">Zoom In</p></TooltipContent>
            </Tooltip>
          </div>

          <div className="w-px h-6 bg-black mx-1" />

          {/* Export */}
          <Tooltip>
            <TooltipTrigger asChild>
              <button onClick={() => setShowExportDialog(true)} className="h-8 px-3 flex items-center gap-1 border-2 border-black hover:bg-gray-100 active:bg-gray-200 text-xs font-bold" style={{ borderRadius: 0 }}>
                <TbDownload size={14} />
                <span>Export</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="border-2 border-black" style={{ borderRadius: 0 }}><p className="text-xs">Export Image</p></TooltipContent>
          </Tooltip>

          {/* Clear */}
          <Tooltip>
            <TooltipTrigger asChild>
              <button onClick={() => setShowClearDialog(true)} className="h-8 px-3 flex items-center gap-1 border-2 border-black text-xs font-bold" style={{ borderRadius: 0, color: '#FF0000', borderColor: '#FF0000' }}>
                <TbTrash size={14} />
                <span>Clear</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="border-2 border-black" style={{ borderRadius: 0 }}><p className="text-xs">Clear Canvas</p></TooltipContent>
          </Tooltip>
        </div>

        {/* ================================================================ */}
        {/* MAIN AREA                                                        */}
        {/* ================================================================ */}
        <div className="flex flex-1 overflow-hidden">
          {/* -------------------------------------------------------------- */}
          {/* LEFT TOOLBAR                                                    */}
          {/* -------------------------------------------------------------- */}
          <div className="w-14 border-r-2 border-black bg-white flex flex-col items-center py-2 gap-0.5 shrink-0">
            {TOOLS.map((tool) => (
              <Tooltip key={tool.id}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setActiveTool(tool.id)}
                    className={cn(
                      "w-10 h-10 flex items-center justify-center relative transition-colors",
                      activeTool === tool.id ? 'bg-gray-100' : 'hover:bg-gray-50'
                    )}
                    style={{ borderRadius: 0 }}
                  >
                    {activeTool === tool.id && (
                      <div className="absolute left-0 top-0 bottom-0 w-1" style={{ backgroundColor: '#FF0000' }} />
                    )}
                    {tool.icon}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" className="border-2 border-black" style={{ borderRadius: 0 }}>
                  <p className="text-xs font-medium">{tool.label} <span className="opacity-50">({tool.shortcut})</span></p>
                </TooltipContent>
              </Tooltip>
            ))}

            <div className="flex-1" />

            {/* Foreground / Background Color indicator */}
            <div className="relative w-10 h-10 mb-1">
              <div
                className="absolute bottom-0 right-0 w-6 h-6 border-2 border-black"
                style={{ backgroundColor: backgroundColor, borderRadius: 0 }}
              />
              <div
                className="absolute top-0 left-0 w-6 h-6 border-2 border-black z-10"
                style={{ backgroundColor: foregroundColor, borderRadius: 0 }}
              />
              <button
                onClick={swapColors}
                className="absolute bottom-0 left-0 top-0 right-0 flex items-end justify-end z-20"
                title="Swap colors"
              >
                <BiSwapVertical size={10} className="mb-px mr-px opacity-60" />
              </button>
            </div>
          </div>

          {/* -------------------------------------------------------------- */}
          {/* CANVAS AREA                                                     */}
          {/* -------------------------------------------------------------- */}
          <div
            ref={containerRef}
            className={cn("flex-1 overflow-hidden relative bg-gray-200", getCursorClass())}
            style={{ background: '#D0D0D0' }}
          >
            {/* Canvas wrapper with zoom and pan transforms */}
            <div
              className="absolute"
              style={{
                transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoom / 100})`,
                transformOrigin: 'center center',
                left: '50%',
                top: '50%',
                marginLeft: -(canvasSizeRef.current.w / 2),
                marginTop: -(canvasSizeRef.current.h / 2),
              }}
            >
              {/* Checkerboard background */}
              <canvas
                ref={checkerCanvasRef}
                className="absolute top-0 left-0"
                style={{ imageRendering: 'pixelated' }}
              />
              {/* Main drawing canvas */}
              <canvas
                ref={mainCanvasRef}
                className="absolute top-0 left-0"
                onMouseDown={startDraw}
                onMouseMove={draw}
                onMouseUp={endDraw}
                onMouseLeave={() => { endDraw(); setShowCursor(false) }}
                onMouseEnter={() => setShowCursor(true)}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
              />
              {/* Overlay canvas for shape previews */}
              <canvas
                ref={overlayCanvasRef}
                className="absolute top-0 left-0 pointer-events-none"
              />
            </div>

            {/* Empty state hint */}
            {!hasDrawn && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="text-center">
                  <p className="text-sm font-medium text-gray-500 uppercase tracking-widest">Start drawing</p>
                  <p className="text-xs text-gray-400 mt-1">Pick a tool from the left toolbar</p>
                </div>
              </div>
            )}

            {/* Brush cursor overlay */}
            {showBrushCursor && showCursor && (
              <div
                className="fixed pointer-events-none z-50"
                style={{
                  left: cursorPos.x,
                  top: cursorPos.y,
                  width: brushSize * (zoom / 100),
                  height: brushSize * (zoom / 100),
                  transform: 'translate(-50%, -50%)',
                  border: '1.5px solid black',
                  borderRadius: '50%',
                  boxShadow: '0 0 0 1px white',
                }}
              />
            )}
          </div>

          {/* -------------------------------------------------------------- */}
          {/* RIGHT COLOR PANEL                                               */}
          {/* -------------------------------------------------------------- */}
          {isColorPanelOpen && (
            <div className="w-60 border-l-2 border-black bg-white overflow-y-auto shrink-0">
              <div className="p-3 space-y-4">
                {/* Panel header */}
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-widest">Color</h2>
                  <button onClick={() => setIsColorPanelOpen(false)} className="text-xs font-bold uppercase tracking-wider hover:text-red-600">Close</button>
                </div>

                <Separator className="bg-black" style={{ height: 2 }} />

                {/* HSL Color Picker */}
                <HslPicker
                  hue={pickerHue}
                  saturation={pickerSaturation}
                  lightness={pickerLightness}
                  onHueChange={handlePickerHueChange}
                  onSLChange={handlePickerSLChange}
                />

                {/* Color preview */}
                <div className="flex gap-2">
                  <div className="w-10 h-10 border-2 border-black shrink-0" style={{ backgroundColor: foregroundColor, borderRadius: 0 }} />
                  <div className="flex-1 space-y-1">
                    <Label className="text-xs font-bold uppercase">HEX</Label>
                    <Input
                      value={hexInput}
                      onChange={(e) => handleHexInputChange(e.target.value)}
                      className="h-7 text-xs font-mono border-2 border-black"
                      style={{ borderRadius: 0 }}
                      maxLength={7}
                    />
                  </div>
                </div>

                {/* RGB Inputs */}
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <Label className="text-xs font-bold">R</Label>
                    <Input
                      type="number"
                      value={rgbR}
                      onChange={(e) => handleRgbChange('r', parseInt(e.target.value) || 0)}
                      className="h-7 text-xs border-2 border-black"
                      style={{ borderRadius: 0 }}
                      min={0}
                      max={255}
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-bold">G</Label>
                    <Input
                      type="number"
                      value={rgbG}
                      onChange={(e) => handleRgbChange('g', parseInt(e.target.value) || 0)}
                      className="h-7 text-xs border-2 border-black"
                      style={{ borderRadius: 0 }}
                      min={0}
                      max={255}
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-bold">B</Label>
                    <Input
                      type="number"
                      value={rgbB}
                      onChange={(e) => handleRgbChange('b', parseInt(e.target.value) || 0)}
                      className="h-7 text-xs border-2 border-black"
                      style={{ borderRadius: 0 }}
                      min={0}
                      max={255}
                    />
                  </div>
                </div>

                <Separator className="bg-black" style={{ height: 2 }} />

                {/* Foreground / Background with swap */}
                <div>
                  <Label className="text-xs font-bold uppercase tracking-wider">Foreground / Background</Label>
                  <div className="flex items-center gap-2 mt-2">
                    <div className="relative w-16 h-10">
                      <div className="absolute bottom-0 right-0 w-8 h-8 border-2 border-black" style={{ backgroundColor: backgroundColor, borderRadius: 0 }} />
                      <div className="absolute top-0 left-0 w-8 h-8 border-2 border-black z-10" style={{ backgroundColor: foregroundColor, borderRadius: 0 }} />
                    </div>
                    <button onClick={swapColors} className="w-8 h-8 flex items-center justify-center border-2 border-black hover:bg-gray-100" style={{ borderRadius: 0 }}>
                      <BiSwapVertical size={16} />
                    </button>
                  </div>
                </div>

                <Separator className="bg-black" style={{ height: 2 }} />

                {/* Recent Colors */}
                {recentColors.length > 0 && (
                  <div>
                    <Label className="text-xs font-bold uppercase tracking-wider">Recent</Label>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {recentColors.map((color, idx) => (
                        <button
                          key={`recent-${idx}`}
                          onClick={() => setFgColor(color)}
                          className={cn("w-6 h-6 border-2", foregroundColor === color ? 'border-red-600' : 'border-black')}
                          style={{ backgroundColor: color, borderRadius: 0 }}
                          title={color}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Preset Swatches */}
                <div>
                  <Label className="text-xs font-bold uppercase tracking-wider">Swatches</Label>
                  <div className="grid grid-cols-6 gap-1 mt-2">
                    {PRESET_COLORS.map((color) => (
                      <button
                        key={color}
                        onClick={() => setFgColor(color)}
                        className={cn("w-full aspect-square border-2", foregroundColor === color ? 'border-red-600' : 'border-black')}
                        style={{ backgroundColor: color, borderRadius: 0 }}
                        title={color}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Collapsed color panel toggle */}
          {!isColorPanelOpen && (
            <div className="w-10 border-l-2 border-black bg-white flex flex-col items-center py-2 shrink-0">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setIsColorPanelOpen(true)}
                    className="w-8 h-8 border-2 border-black flex items-center justify-center hover:bg-gray-100"
                    style={{ borderRadius: 0 }}
                  >
                    <div className="w-4 h-4 border border-black" style={{ backgroundColor: foregroundColor, borderRadius: 0 }} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="left" className="border-2 border-black" style={{ borderRadius: 0 }}>
                  <p className="text-xs">Open Color Panel</p>
                </TooltipContent>
              </Tooltip>
            </div>
          )}
        </div>

        {/* ================================================================ */}
        {/* BOTTOM STATUS BAR                                                */}
        {/* ================================================================ */}
        <div className="h-6 border-t-2 border-black bg-white flex items-center px-3 text-xs font-medium shrink-0">
          <span className="uppercase tracking-wider opacity-60">
            {TOOLS.find(t => t.id === activeTool)?.label ?? 'Brush'}
          </span>
          <div className="w-px h-3 bg-black mx-3 opacity-30" />
          <span className="tabular-nums opacity-60">{canvasSizeRef.current.w} x {canvasSizeRef.current.h}px</span>
          <div className="flex-1" />
          <span className="opacity-40 tracking-wider uppercase">Swiss Design</span>
        </div>

        {/* ================================================================ */}
        {/* EXPORT DIALOG                                                    */}
        {/* ================================================================ */}
        <Dialog open={showExportDialog} onOpenChange={setShowExportDialog}>
          <DialogContent className="border-2 border-black" style={{ borderRadius: 0 }}>
            <DialogHeader>
              <DialogTitle className="text-sm font-bold uppercase tracking-widest">Export Image</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              {/* Format selection */}
              <div>
                <Label className="text-xs font-bold uppercase">Format</Label>
                <div className="flex gap-2 mt-2">
                  <button
                    onClick={() => setExportFormat('png')}
                    className={cn("px-4 py-2 text-xs font-bold border-2 border-black", exportFormat === 'png' ? 'bg-black text-white' : 'bg-white text-black hover:bg-gray-100')}
                    style={{ borderRadius: 0 }}
                  >
                    PNG
                  </button>
                  <button
                    onClick={() => setExportFormat('jpg')}
                    className={cn("px-4 py-2 text-xs font-bold border-2 border-black", exportFormat === 'jpg' ? 'bg-black text-white' : 'bg-white text-black hover:bg-gray-100')}
                    style={{ borderRadius: 0 }}
                  >
                    JPG
                  </button>
                </div>
              </div>

              {/* JPG Quality */}
              {exportFormat === 'jpg' && (
                <div>
                  <Label className="text-xs font-bold uppercase">Quality: {exportQuality}%</Label>
                  <Slider
                    value={[exportQuality]}
                    onValueChange={(v) => setExportQuality(v[0])}
                    min={10}
                    max={100}
                    step={5}
                    className="mt-2"
                  />
                </div>
              )}

              {/* Filename */}
              <div>
                <Label className="text-xs font-bold uppercase">Filename</Label>
                <Input
                  value={exportFilename}
                  onChange={(e) => setExportFilename(e.target.value)}
                  className="mt-1 border-2 border-black text-sm"
                  style={{ borderRadius: 0 }}
                />
              </div>
            </div>
            <DialogFooter>
              <button onClick={() => setShowExportDialog(false)} className="px-4 py-2 text-xs font-bold border-2 border-black bg-white hover:bg-gray-100" style={{ borderRadius: 0 }}>Cancel</button>
              <button onClick={handleExport} className="px-4 py-2 text-xs font-bold border-2 text-white" style={{ borderRadius: 0, backgroundColor: '#FF0000', borderColor: '#FF0000' }}>
                <span className="flex items-center gap-1"><TbDownload size={14} /> Download</span>
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ================================================================ */}
        {/* CLEAR CONFIRMATION DIALOG                                        */}
        {/* ================================================================ */}
        <AlertDialog open={showClearDialog} onOpenChange={setShowClearDialog}>
          <AlertDialogContent className="border-2 border-black" style={{ borderRadius: 0 }}>
            <AlertDialogHeader>
              <AlertDialogTitle className="text-sm font-bold uppercase tracking-widest">Clear Canvas</AlertDialogTitle>
              <AlertDialogDescription className="text-xs">
                This will erase everything on the canvas and reset the history. This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="border-2 border-black text-xs font-bold" style={{ borderRadius: 0 }}>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={clearCanvas} className="border-2 text-white text-xs font-bold" style={{ borderRadius: 0, backgroundColor: '#FF0000', borderColor: '#FF0000' }}>Clear Everything</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </TooltipProvider>
  )
}
