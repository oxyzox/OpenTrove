import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Focus,
  Image as ImageIcon,
  KeyRound,
  LayoutGrid,
  Link2,
  Minus,
  Network,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Table2,
  TerminalSquare,
  X,
} from "lucide-react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import { cn } from "@/lib/cn"
import { formatBytes, formatCount } from "@/lib/format"
import { useTheme } from "@/lib/theme"
import type {
  AdvisorResponse,
  Connection,
  SchemaGraphColumn,
  SchemaGraphEdge,
  SchemaGraphNode,
  SchemaGraphResponse,
} from "@/types"

interface NodePos {
  x: number
  y: number
}

type LayoutMode = "layered" | "grid"

const NODE_WIDTH = 264
const HEADER_HEIGHT = 50
const ROW_HEIGHT = 27
const MAX_VISIBLE_COLS = 14

function getVisibleColumns(node: SchemaGraphNode, keysOnly: boolean): SchemaGraphColumn[] {
  if (keysOnly) {
    const keys = node.columns.filter((c) => c.isPrimaryKey || c.isForeignKey)
    return keys.length > 0 ? keys : node.columns.slice(0, 3)
  }
  return node.columns.slice(0, MAX_VISIBLE_COLS)
}

function computeNodeHeight(node: SchemaGraphNode, keysOnly: boolean): number {
  const visible = getVisibleColumns(node, keysOnly)
  const hiddenCount = node.columns.length - visible.length
  const extra = hiddenCount > 0 ? 24 : 0
  return HEADER_HEIGHT + Math.max(1, visible.length) * ROW_HEIGHT + extra + 10
}

/**
 * Relationship-aware layered layout: places referenced parent tables to the left
 * and dependent child tables to the right so FK curves flow cleanly.
 */
function buildLayeredLayout(
  nodes: SchemaGraphNode[],
  edges: SchemaGraphEdge[],
  keysOnly: boolean,
): Record<string, NodePos> {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]))
  const parentsOf = new Map<string, Set<string>>()
  const childrenOf = new Map<string, Set<string>>()

  for (const n of nodes) {
    parentsOf.set(n.id, new Set())
    childrenOf.set(n.id, new Set())
  }

  for (const e of edges) {
    if (e.from === e.to) continue
    // e.from references e.to => e.to is parent, e.from is child
    if (nodeMap.has(e.from) && nodeMap.has(e.to)) {
      parentsOf.get(e.from)!.add(e.to)
      childrenOf.get(e.to)!.add(e.from)
    }
  }

  // Assign topological rank (depth from root parent tables)
  const depth = new Map<string, number>()
  const queue: string[] = []
  for (const n of nodes) {
    if ((parentsOf.get(n.id)?.size ?? 0) === 0) {
      depth.set(n.id, 0)
      queue.push(n.id)
    }
  }

  let head = 0
  while (head < queue.length) {
    const cur = queue[head++]
    const curDepth = depth.get(cur) ?? 0
    for (const child of childrenOf.get(cur) ?? []) {
      const nextDepth = Math.min(6, curDepth + 1)
      if (!depth.has(child) || nextDepth > (depth.get(child) ?? 0)) {
        depth.set(child, nextDepth)
        queue.push(child)
      }
    }
  }

  // Any cyclic nodes not yet placed get assigned rank 1
  for (const n of nodes) {
    if (!depth.has(n.id)) depth.set(n.id, 1)
  }

  // Separate isolated tables (no edges at all) into clean columns after connected layers
  const connected = nodes.filter(
    (n) => (parentsOf.get(n.id)?.size ?? 0) > 0 || (childrenOf.get(n.id)?.size ?? 0) > 0,
  )
  const isolated = nodes.filter(
    (n) => (parentsOf.get(n.id)?.size ?? 0) === 0 && (childrenOf.get(n.id)?.size ?? 0) === 0,
  )

  const layers = new Map<number, SchemaGraphNode[]>()
  for (const n of connected) {
    const d = depth.get(n.id) ?? 0
    const arr = layers.get(d) ?? []
    arr.push(n)
    layers.set(d, arr)
  }

  const gapX = 110
  const gapY = 44
  const positions: Record<string, NodePos> = {}
  const sortedLayerKeys = [...layers.keys()].sort((a, b) => a - b)

  let nextColIdx = 0
  for (const k of sortedLayerKeys) {
    const colNodes = layers.get(k)!
    let y = 56
    for (const n of colNodes) {
      positions[n.id] = { x: 56 + nextColIdx * (NODE_WIDTH + gapX), y }
      y += computeNodeHeight(n, keysOnly) + gapY
    }
    nextColIdx++
  }

  // Pack isolated tables cleanly in columns to the right (or grid if all tables are isolated)
  if (isolated.length > 0) {
    const isoCols =
      connected.length === 0
        ? Math.max(1, Math.min(4, Math.ceil(Math.sqrt(isolated.length))))
        : Math.max(1, Math.min(3, Math.ceil(isolated.length / 3)))
    const colHeights = new Array<number>(isoCols).fill(56)
    const startX = 56 + nextColIdx * (NODE_WIDTH + gapX)

    for (const n of isolated) {
      let best = 0
      for (let i = 1; i < isoCols; i++) {
        if (colHeights[i] < colHeights[best]) best = i
      }
      positions[n.id] = {
        x: startX + best * (NODE_WIDTH + 72),
        y: colHeights[best],
      }
      colHeights[best] += computeNodeHeight(n, keysOnly) + gapY
    }
  }

  return positions
}

function buildGridLayout(nodes: SchemaGraphNode[], keysOnly: boolean): Record<string, NodePos> {
  const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(nodes.length))))
  const gapX = 76
  const gapY = 44
  const colHeights = new Array<number>(cols).fill(56)
  const positions: Record<string, NodePos> = {}

  for (const node of nodes) {
    let bestCol = 0
    for (let c = 1; c < cols; c++) {
      if (colHeights[c] < colHeights[bestCol]) bestCol = c
    }
    positions[node.id] = {
      x: 56 + bestCol * (NODE_WIDTH + gapX),
      y: colHeights[bestCol],
    }
    colHeights[bestCol] += computeNodeHeight(node, keysOnly) + gapY
  }

  return positions
}

function buildTableDdl(node: SchemaGraphNode, edges: SchemaGraphEdge[]): string {
  const pks = node.columns.filter((c) => c.isPrimaryKey).map((c) => `"${c.name}"`)
  const lines = node.columns.map((c) => {
    const nullSql = c.nullable ? "" : " NOT NULL"
    const defSql = c.defaultValue ? ` DEFAULT ${c.defaultValue}` : ""
    return `  "${c.name}" ${c.type}${nullSql}${defSql}`
  })
  if (pks.length > 0) {
    lines.push(`  PRIMARY KEY (${pks.join(", ")})`)
  }
  const outgoing = edges.filter((e) => e.from === node.id)
  for (const fk of outgoing) {
    lines.push(
      `  CONSTRAINT "${fk.constraintName}" FOREIGN KEY ("${fk.fromColumn}") REFERENCES ${fk.to} ("${fk.toColumn}")`,
    )
  }
  return `CREATE TABLE "${node.schema}"."${node.name}" (\n${lines.join(",\n")}\n);`
}

function buildSchemaDdl(graph: SchemaGraphResponse): string {
  return graph.nodes.map((n) => buildTableDdl(n, graph.edges)).join("\n\n")
}

function buildSchemaDbml(graph: SchemaGraphResponse): string {
  const tables = graph.nodes.map((n) => {
    const cols = n.columns.map((c) => {
      const attrs: string[] = []
      if (c.isPrimaryKey) attrs.push("pk")
      if (!c.nullable && !c.isPrimaryKey) attrs.push("not null")
      if (c.defaultValue) attrs.push(`default: \`${c.defaultValue}\``)
      const suffix = attrs.length > 0 ? ` [${attrs.join(", ")}]` : ""
      return `  ${c.name} ${c.type}${suffix}`
    })
    return `Table ${n.schema}.${n.name} {\n${cols.join("\n")}\n}`
  })
  const refs = graph.edges.map(
    (e) => `Ref: ${e.from}.${e.fromColumn} > ${e.to}.${e.toColumn}`,
  )
  return [...tables, ...(refs.length > 0 ? ["", ...refs] : [])].join("\n\n")
}

function computeEdgeGeometry(
  edge: SchemaGraphEdge,
  fromNode: SchemaGraphNode,
  toNode: SchemaGraphNode,
  fromPos: NodePos,
  toPos: NodePos,
  keysOnly: boolean,
) {
  const fromCols = getVisibleColumns(fromNode, keysOnly)
  const toCols = getVisibleColumns(toNode, keysOnly)

  const rawFromIdx = fromCols.findIndex((c) => c.name === edge.fromColumn)
  const rawToIdx = toCols.findIndex((c) => c.name === edge.toColumn)
  const fromIdx = rawFromIdx >= 0 ? rawFromIdx : 0
  const toIdx = rawToIdx >= 0 ? rawToIdx : 0

  const y1 = fromPos.y + HEADER_HEIGHT + 4 + fromIdx * ROW_HEIGHT + ROW_HEIGHT / 2
  const y2 = toPos.y + HEADER_HEIGHT + 4 + toIdx * ROW_HEIGHT + ROW_HEIGHT / 2

  // Handle self-referencing foreign key cleanly with a right-side loop
  if (edge.from === edge.to) {
    const xRight = fromPos.x + NODE_WIDTH
    const loopW = 54
    const path = `M ${xRight} ${y1} C ${xRight + loopW} ${y1}, ${xRight + loopW} ${y2}, ${xRight} ${y2}`
    return {
      path,
      x1: xRight,
      y1,
      x2: xRight,
      y2,
      fromDir: 1 as const,
      toDir: 1 as const,
      midX: xRight + loopW * 0.78,
      midY: (y1 + y2) / 2,
    }
  }

  const fromCenterX = fromPos.x + NODE_WIDTH / 2
  const toCenterX = toPos.x + NODE_WIDTH / 2
  const toIsRight = toCenterX >= fromCenterX

  const x1 = toIsRight ? fromPos.x + NODE_WIDTH : fromPos.x
  const x2 = toIsRight ? toPos.x : toPos.x + NODE_WIDTH
  const fromDir = toIsRight ? (1 as const) : (-1 as const)
  const toDir = toIsRight ? (-1 as const) : (1 as const)

  const dist = Math.abs(x2 - x1)
  const curve = Math.max(54, Math.min(180, dist * 0.48))
  const c1x = x1 + fromDir * curve
  const c2x = x2 + toDir * curve

  const path = `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`
  // Cubic bezier midpoint at t=0.5
  const midX = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2
  const midY = (y1 + y2) / 2

  return { path, x1, y1, x2, y2, fromDir, toDir, midX, midY }
}

export function SchemaPage({
  connection,
  onOpenNewConnection,
}: {
  connection: Connection | null
  onOpenNewConnection: () => void
}) {
  const navigate = useNavigate()
  const { theme } = useTheme()
  const [tab, setTab] = useState<"diagram" | "advisor">("diagram")
  const [graph, setGraph] = useState<SchemaGraphResponse | null>(null)
  const [advisor, setAdvisor] = useState<AdvisorResponse | null>(null)
  const [loading, setLoading] = useState(Boolean(connection))
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  // Diagram state
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("layered")
  const [keysOnly, setKeysOnly] = useState(false)
  const [positions, setPositions] = useState<Record<string, NodePos>>({})
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState<NodePos>({ x: 0, y: 0 })
  const [isPanning, setIsPanning] = useState(false)
  const [search, setSearch] = useState("")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null)

  const viewportRef = useRef<HTMLDivElement>(null)
  const dragNodeRef = useRef<{
    nodeId: string
    startClientX: number
    startClientY: number
    origX: number
    origY: number
  } | null>(null)
  const panDragRef = useRef<{
    startClientX: number
    startClientY: number
    origX: number
    origY: number
  } | null>(null)

  const fitToView = useCallback(
    (
      nodes: SchemaGraphNode[],
      posMap: Record<string, NodePos>,
      compactKeys: boolean,
    ) => {
      const vp = viewportRef.current
      if (!vp || nodes.length === 0) {
        setZoom(1)
        setPan({ x: 0, y: 0 })
        return
      }
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const n of nodes) {
        const p = posMap[n.id] ?? { x: 56, y: 56 }
        const h = computeNodeHeight(n, compactKeys)
        minX = Math.min(minX, p.x)
        minY = Math.min(minY, p.y)
        maxX = Math.max(maxX, p.x + NODE_WIDTH)
        maxY = Math.max(maxY, p.y + h)
      }
      const contentW = Math.max(300, maxX - minX + 112)
      const contentH = Math.max(240, maxY - minY + 112)
      const vpW = vp.clientWidth || 1000
      const vpH = vp.clientHeight || 620
      const nextZoom = Math.max(0.45, Math.min(1, Math.min(vpW / contentW, vpH / contentH)))
      const offsetX = Math.round((vpW - (maxX - minX) * nextZoom) / 2 - minX * nextZoom)
      const offsetY = Math.round((vpH - (maxY - minY) * nextZoom) / 2 - minY * nextZoom)
      setZoom(Number(nextZoom.toFixed(2)))
      setPan({ x: offsetX, y: Math.max(24, offsetY) })
    },
    [],
  )

  useEffect(() => {
    if (!connection) {
      setGraph(null)
      setAdvisor(null)
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    setError(null)
    Promise.all([api.db.schemaGraph(connection.id), api.db.advisor(connection.id)])
      .then(([g, a]) => {
        if (!active) return
        setGraph(g)
        setAdvisor(a)
        const nextPos = buildLayeredLayout(g.nodes, g.edges, false)
        setPositions(nextPos)
        setLoading(false)
        requestAnimationFrame(() => fitToView(g.nodes, nextPos, false))
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : "Failed to inspect database schema.")
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [connection, tick, fitToView])

  useEffect(() => {
    function onPointerMove(e: PointerEvent) {
      const nodeDrag = dragNodeRef.current
      if (nodeDrag) {
        const dx = (e.clientX - nodeDrag.startClientX) / zoom
        const dy = (e.clientY - nodeDrag.startClientY) / zoom
        setPositions((prev) => ({
          ...prev,
          [nodeDrag.nodeId]: {
            x: Math.round(nodeDrag.origX + dx),
            y: Math.round(nodeDrag.origY + dy),
          },
        }))
        return
      }
      const pDrag = panDragRef.current
      if (pDrag) {
        setPan({
          x: Math.round(pDrag.origX + (e.clientX - pDrag.startClientX)),
          y: Math.round(pDrag.origY + (e.clientY - pDrag.startClientY)),
        })
      }
    }
    function onPointerUp() {
      dragNodeRef.current = null
      if (panDragRef.current) {
        panDragRef.current = null
        setIsPanning(false)
      }
    }
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    return () => {
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
    }
  }, [zoom])

  const focusNodeId = hoveredId ?? selectedId

  const connectedToFocus = useMemo(() => {
    if (!focusNodeId || !graph) return null
    const set = new Set<string>([focusNodeId])
    for (const e of graph.edges) {
      if (e.from === focusNodeId) set.add(e.to)
      if (e.to === focusNodeId) set.add(e.from)
    }
    return set
  }, [focusNodeId, graph])

  const matchedIds = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q || !graph) return null
    return new Set(
      graph.nodes
        .filter(
          (n) =>
            n.id.toLowerCase().includes(q) ||
            n.columns.some((c) => c.name.toLowerCase().includes(q)),
        )
        .map((n) => n.id),
    )
  }, [graph, search])

  const worldBounds = useMemo(() => {
    if (!graph || graph.nodes.length === 0) {
      return { minX: 0, minY: 0, maxX: 960, maxY: 600, width: 960, height: 600 }
    }
    let minX = 0
    let minY = 0
    let maxX = 960
    let maxY = 600
    for (const n of graph.nodes) {
      const p = positions[n.id] ?? { x: 56, y: 56 }
      const h = computeNodeHeight(n, keysOnly)
      minX = Math.min(minX, p.x - 40)
      minY = Math.min(minY, p.y - 40)
      maxX = Math.max(maxX, p.x + NODE_WIDTH + 100)
      maxY = Math.max(maxY, p.y + h + 100)
    }
    return {
      minX,
      minY,
      maxX,
      maxY,
      width: Math.max(960, maxX - minX),
      height: Math.max(600, maxY - minY),
    }
  }, [graph, positions, keysOnly])

  const selectedNode = useMemo(
    () => (selectedId && graph ? graph.nodes.find((n) => n.id === selectedId) ?? null : null),
    [selectedId, graph],
  )

  function applyLayout(mode: LayoutMode, nextKeysOnly = keysOnly) {
    if (!graph) return
    setLayoutMode(mode)
    const nextPos =
      mode === "layered"
        ? buildLayeredLayout(graph.nodes, graph.edges, nextKeysOnly)
        : buildGridLayout(graph.nodes, nextKeysOnly)
    setPositions(nextPos)
    requestAnimationFrame(() => fitToView(graph.nodes, nextPos, nextKeysOnly))
  }

  function focusAndCenter(nodeId: string) {
    setSelectedId(nodeId)
    const vp = viewportRef.current
    const pos = positions[nodeId]
    const node = graph?.nodes.find((n) => n.id === nodeId)
    if (!vp || !pos || !node) return
    const h = computeNodeHeight(node, keysOnly)
    const targetX = vp.clientWidth / 2 - (pos.x + NODE_WIDTH / 2) * zoom - (selectedId ? 120 : 0)
    const targetY = vp.clientHeight / 2 - (pos.y + h / 2) * zoom
    setPan({ x: Math.round(targetX), y: Math.round(targetY) })
  }

  function buildExportSvgString(): string | null {
    if (!graph) return null
    const isDark = theme === "dark"
    const bg = isDark ? "#0a0a0a" : "#fafafa"
    const cardBg = isDark ? "#111111" : "#ffffff"
    const headerBg = isDark ? "#161616" : "#f5f5f5"
    const border = isDark ? "#2a2a2a" : "#dcdcdc"
    const hairline = isDark ? "#242424" : "#ebebeb"
    const ink = isDark ? "#ededed" : "#171717"
    const muted = isDark ? "#888888" : "#666666"
    const green = isDark ? "#3fb950" : "#297a3a"

    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const n of graph.nodes) {
      const p = positions[n.id] ?? { x: 56, y: 56 }
      const h = computeNodeHeight(n, keysOnly)
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x + NODE_WIDTH)
      maxY = Math.max(maxY, p.y + h)
    }
    const pad = 48
    const ox = minX - pad
    const oy = minY - pad
    const w = Math.max(600, maxX - minX + pad * 2)
    const h = Math.max(400, maxY - minY + pad * 2)

    const edgeSvg = graph.edges
      .map((edge) => {
        const fromNode = graph.nodes.find((n) => n.id === edge.from)
        const toNode = graph.nodes.find((n) => n.id === edge.to)
        const fromPos = positions[edge.from]
        const toPos = positions[edge.to]
        if (!fromNode || !toNode || !fromPos || !toPos) return ""
        const g = computeEdgeGeometry(
          edge,
          fromNode,
          toNode,
          { x: fromPos.x - ox, y: fromPos.y - oy },
          { x: toPos.x - ox, y: toPos.y - oy },
          keysOnly,
        )
        const cfX = g.x1 + g.fromDir * 10
        const barX = g.x2 + g.toDir * 8
        return `<g>
          <path d="${g.path}" fill="none" stroke="${green}" stroke-width="1.6" stroke-opacity="0.75" />
          <path d="M ${cfX} ${g.y1} L ${g.x1} ${g.y1 - 5} M ${cfX} ${g.y1} L ${g.x1} ${g.y1 + 5}" stroke="${green}" stroke-width="1.5" />
          <line x1="${barX}" y1="${g.y2 - 5}" x2="${barX}" y2="${g.y2 + 5}" stroke="${green}" stroke-width="1.75" />
        </g>`
      })
      .join("")

    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

    const nodesSvg = graph.nodes
      .map((node) => {
        const p = positions[node.id] ?? { x: 56, y: 56 }
        const nx = p.x - ox
        const ny = p.y - oy
        const nh = computeNodeHeight(node, keysOnly)
        const cols = getVisibleColumns(node, keysOnly)
        const colsSvg = cols
          .map((c, i) => {
            const cy = ny + HEADER_HEIGHT + 18 + i * ROW_HEIGHT
            const tag = c.isPrimaryKey ? "PK " : c.isForeignKey ? "FK " : ""
            const tagColor = c.isForeignKey ? green : ink
            return `<text x="${nx + 12}" y="${cy}" font-family="monospace" font-size="11" fill="${tagColor}">${esc(tag)}${esc(c.name)}</text>
              <text x="${nx + NODE_WIDTH - 12}" y="${cy}" font-family="monospace" font-size="10" fill="${muted}" text-anchor="end">${esc(c.type)}${c.nullable ? "?" : ""}</text>`
          })
          .join("")

        return `<g>
          <rect x="${nx}" y="${ny}" width="${NODE_WIDTH}" height="${nh}" rx="6" fill="${cardBg}" stroke="${border}" />
          <path d="M ${nx} ${ny + 6} Q ${nx} ${ny} ${nx + 6} ${ny} L ${nx + NODE_WIDTH - 6} ${ny} Q ${nx + NODE_WIDTH} ${ny} ${nx + NODE_WIDTH} ${ny + 6} L ${nx + NODE_WIDTH} ${ny + HEADER_HEIGHT} L ${nx} ${ny + HEADER_HEIGHT} Z" fill="${headerBg}" />
          <line x1="${nx}" y1="${ny + HEADER_HEIGHT}" x2="${nx + NODE_WIDTH}" y2="${ny + HEADER_HEIGHT}" stroke="${hairline}" />
          <text x="${nx + 12}" y="${ny + 22}" font-family="monospace" font-size="12" font-weight="600" fill="${ink}">${esc(node.schema)}.${esc(node.name)}</text>
          <text x="${nx + 12}" y="${ny + 39}" font-family="monospace" font-size="10" fill="${muted}">~${formatCount(node.rowEstimate)} rows · ${formatBytes(node.totalBytes)}</text>
          ${colsSvg}
        </g>`
      })
      .join("")

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w)}" height="${Math.round(h)}" viewBox="0 0 ${Math.round(w)} ${Math.round(h)}">
      <rect width="100%" height="100%" fill="${bg}" />
      ${edgeSvg}
      ${nodesSvg}
    </svg>`
  }

  function handleExportSvg() {
    const svg = buildExportSvgString()
    if (!svg) return
    const blob = new Blob([svg], { type: "image/svg+xml" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `${connection?.database ?? "schema"}-er-diagram.svg`
    a.click()
    URL.revokeObjectURL(url)
    toast.success("Exported ER diagram SVG")
  }

  function handleExportPng() {
    const svg = buildExportSvgString()
    if (!svg) return
    const img = new Image()
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    img.onload = () => {
      const scale = 2
      const canvas = document.createElement("canvas")
      canvas.width = img.width * scale
      canvas.height = img.height * scale
      const ctx = canvas.getContext("2d")
      if (ctx) {
        ctx.scale(scale, scale)
        ctx.drawImage(img, 0, 0)
        canvas.toBlob((pngBlob) => {
          if (!pngBlob) return
          const pngUrl = URL.createObjectURL(pngBlob)
          const a = document.createElement("a")
          a.href = pngUrl
          a.download = `${connection?.database ?? "schema"}-er-diagram.png`
          a.click()
          URL.revokeObjectURL(pngUrl)
          toast.success("Exported 2x PNG diagram")
        }, "image/png")
      }
      URL.revokeObjectURL(url)
    }
    img.src = url
  }

  async function handleCopyDdl() {
    if (!graph) return
    try {
      await navigator.clipboard.writeText(buildSchemaDdl(graph))
      toast.success("Full schema DDL copied")
    } catch {
      toast.error("Clipboard unavailable")
    }
  }

  async function handleCopyDbml() {
    if (!graph) return
    try {
      await navigator.clipboard.writeText(buildSchemaDbml(graph))
      toast.success("DBML copied (dbdiagram.io compatible)")
    } catch {
      toast.error("Clipboard unavailable")
    }
  }

  if (!connection) {
    return (
      <Card className="mx-auto max-w-[540px] p-6">
        <p className="eyebrow text-ink-muted">NO ACTIVE CONNECTION</p>
        <h1 className="mt-2 text-[24px] font-[450] tracking-[-0.04em] text-ink">
          Connect a database to visualize its schema
        </h1>
        <Button variant="primary" size="sm" className="mt-5" onClick={onOpenNewConnection}>
          <Plus className="size-3.5" strokeWidth={1.6} />
          <span>Add PostgreSQL connection</span>
        </Button>
      </Card>
    )
  }

  const warnCount =
    advisor?.checks.filter((c) => c.severity === "warn" || c.severity === "critical").length ?? 0

  const selectedOutgoing = selectedNode && graph
    ? graph.edges.filter((e) => e.from === selectedNode.id)
    : []
  const selectedIncoming = selectedNode && graph
    ? graph.edges.filter((e) => e.to === selectedNode.id)
    : []

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-hairline pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow text-ink-muted">
            {connection.name} · {connection.database}
          </p>
          <h1 className="mt-1.5 text-[30px] font-[450] leading-[1.1] tracking-[-1.5px] text-ink">
            Schema & Health Advisor
          </h1>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="ghost-ring inline-flex rounded-[6px] bg-card p-0.5">
            <button
              type="button"
              onClick={() => setTab("diagram")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors",
                tab === "diagram"
                  ? "bg-inverted text-inverted-fg"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              <Network className="size-3.5" strokeWidth={1.6} />
              <span>ER Diagram</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("advisor")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors",
                tab === "advisor"
                  ? "bg-inverted text-inverted-fg"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              <ShieldCheck className="size-3.5" strokeWidth={1.6} />
              <span>Health Advisor</span>
              {advisor && (
                <span
                  className={cn(
                    "ml-0.5 rounded-full px-1.5 py-0.2 text-[10px]",
                    tab === "advisor"
                      ? "bg-card/20 text-inverted-fg"
                      : warnCount > 0
                        ? "bg-danger-bg text-danger"
                        : "bg-terminal-green-bg text-terminal-green",
                  )}
                >
                  {advisor.score}
                </span>
              )}
            </button>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => setTick((t) => t + 1)}
            disabled={loading}
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} strokeWidth={1.6} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {error ? (
        <Card className="p-6">
          <p className="eyebrow text-danger">SCHEMA INSPECTION FAILED</p>
          <p className="mt-2 font-mono text-[12px] text-ink-secondary">{error}</p>
        </Card>
      ) : loading && !graph ? (
        <Skeleton className="h-[600px]" />
      ) : tab === "diagram" && graph ? (
        <Card className="overflow-hidden">
          {/* Pro Diagram Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-canvas px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative block">
                <span className="sr-only">Highlight tables or columns</span>
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-subtle"
                  strokeWidth={1.6}
                />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter tables or columns…"
                  className="ghost-ring h-8 w-[200px] rounded-[6px] bg-card pl-8 pr-2.5 text-[12px] text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-ink/80"
                />
              </label>

              {/* Layout switcher */}
              <div className="ghost-ring inline-flex rounded-[6px] bg-card p-0.5">
                <button
                  type="button"
                  onClick={() => applyLayout("layered")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-[4px] px-2 py-1 font-mono text-[10px] uppercase tracking-[0.06em]",
                    layoutMode === "layered"
                      ? "bg-inverted text-inverted-fg"
                      : "text-ink-muted hover:text-ink",
                  )}
                >
                  <Network className="size-3" />
                  <span>Layered</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyLayout("grid")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-[4px] px-2 py-1 font-mono text-[10px] uppercase tracking-[0.06em]",
                    layoutMode === "grid"
                      ? "bg-inverted text-inverted-fg"
                      : "text-ink-muted hover:text-ink",
                  )}
                >
                  <LayoutGrid className="size-3" />
                  <span>Grid</span>
                </button>
              </div>

              <Button
                variant={keysOnly ? "primary" : "secondary"}
                size="xs"
                onClick={() => {
                  const next = !keysOnly
                  setKeysOnly(next)
                  applyLayout(layoutMode, next)
                }}
                title="Show only primary & foreign key columns"
              >
                {keysOnly ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                <span>{keysOnly ? "Keys only" : "All cols"}</span>
              </Button>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {/* Zoom controls */}
              <div className="ghost-ring inline-flex items-center rounded-[6px] bg-card">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))}
                  aria-label="Zoom out"
                  className="flex size-7 items-center justify-center text-ink-muted hover:text-ink"
                >
                  <Minus className="size-3.5" />
                </button>
                <span className="w-11 text-center font-mono text-[11px] text-ink tabular-nums">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.1).toFixed(2))))}
                  aria-label="Zoom in"
                  className="flex size-7 items-center justify-center text-ink-muted hover:text-ink"
                >
                  <Plus className="size-3.5" />
                </button>
              </div>

              <Button
                variant="secondary"
                size="xs"
                onClick={() => fitToView(graph.nodes, positions, keysOnly)}
                title="Fit entire schema in viewport"
              >
                <Focus className="size-3" />
                <span>Fit</span>
              </Button>
              <Button variant="secondary" size="xs" onClick={() => void handleCopyDdl()}>
                <Copy className="size-3" />
                <span>DDL</span>
              </Button>
              <Button variant="secondary" size="xs" onClick={() => void handleCopyDbml()}>
                <Code2 className="size-3" />
                <span>DBML</span>
              </Button>
              <Button variant="secondary" size="xs" onClick={handleExportSvg}>
                <Download className="size-3" />
                <span>SVG</span>
              </Button>
              <Button variant="secondary" size="xs" onClick={handleExportPng}>
                <ImageIcon className="size-3" />
                <span>PNG</span>
              </Button>
            </div>
          </div>

          {graph.nodes.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-24 text-center">
              <Table2 className="size-6 text-ink-subtle" strokeWidth={1.5} />
              <p className="mt-3 text-[15px] text-ink">No user tables to visualize yet</p>
              <p className="mt-1 text-[13px] text-ink-muted">
                Create tables on the Tables page or in SQL Editor and they will map here
                automatically.
              </p>
              <Button
                variant="primary"
                size="sm"
                className="mt-5"
                onClick={() => navigate("/tables")}
              >
                Create first table
              </Button>
            </div>
          ) : (
            <div className="relative flex h-[640px] overflow-hidden">
              {/* Interactive Pan + Zoom Canvas */}
              <div
                ref={viewportRef}
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest("[data-er-node]")) return
                  setSelectedId(null)
                  setIsPanning(true)
                  panDragRef.current = {
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: pan.x,
                    origY: pan.y,
                  }
                }}
                onWheel={(e) => {
                  if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
                    e.preventDefault()
                    const delta = e.deltaY < 0 ? 0.08 : -0.08
                    setZoom((z) =>
                      Math.max(0.4, Math.min(1.6, Number((z + delta).toFixed(2)))),
                    )
                  }
                }}
                className={cn(
                  "relative flex-1 overflow-hidden bg-canvas select-none",
                  isPanning ? "cursor-grabbing" : "cursor-grab",
                )}
                style={{
                  backgroundImage:
                    "radial-gradient(var(--border-strong) 1px, transparent 1px)",
                  backgroundSize: `${Math.round(22 * zoom)}px ${Math.round(22 * zoom)}px`,
                  backgroundPosition: `${pan.x}px ${pan.y}px`,
                }}
              >
                {/* World Layer */}
                <div
                  className="absolute left-0 top-0 origin-top-left"
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  }}
                >
                  {/* SVG Foreign-Key Edges with Crow's Foot Markers */}
                  <svg
                    width={worldBounds.width + 600}
                    height={worldBounds.height + 600}
                    className="pointer-events-none absolute left-0 top-0 overflow-visible"
                  >
                    {graph.edges.map((edge) => {
                      const fromNode = graph.nodes.find((n) => n.id === edge.from)
                      const toNode = graph.nodes.find((n) => n.id === edge.to)
                      const fromPos = positions[edge.from]
                      const toPos = positions[edge.to]
                      if (!fromNode || !toNode || !fromPos || !toPos) return null

                      const g = computeEdgeGeometry(
                        edge,
                        fromNode,
                        toNode,
                        fromPos,
                        toPos,
                        keysOnly,
                      )
                      const isActive =
                        hoveredEdgeId === edge.id ||
                        focusNodeId === edge.from ||
                        focusNodeId === edge.to
                      const isMuted = Boolean(focusNodeId) && !isActive

                      const stroke = isActive
                        ? "var(--terminal-green)"
                        : "var(--text-subtle)"
                      const cfX = g.x1 + g.fromDir * 11
                      const barX = g.x2 + g.toDir * 9
                      const bar2X = g.x2 + g.toDir * 13

                      return (
                        <g
                          key={edge.id}
                          style={{ opacity: isMuted ? 0.2 : 1, transition: "opacity 150ms" }}
                        >
                          {/* Invisible wider hit area for hover inspection */}
                          <path
                            d={g.path}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={14}
                            className="pointer-events-auto cursor-pointer"
                            onMouseEnter={() => setHoveredEdgeId(edge.id)}
                            onMouseLeave={() => setHoveredEdgeId(null)}
                            onClick={(e) => {
                              e.stopPropagation()
                              setSelectedId(edge.from)
                            }}
                          />
                          {/* Visible relation curve */}
                          <path
                            d={g.path}
                            fill="none"
                            stroke={stroke}
                            strokeWidth={isActive ? 2 : 1.35}
                            strokeDasharray={isActive ? undefined : "5 4"}
                          />
                          {/* Crow's Foot (many side at FK) */}
                          <path
                            d={`M ${cfX} ${g.y1} L ${g.x1} ${g.y1 - 5.5} M ${cfX} ${g.y1} L ${g.x1} ${g.y1 + 5.5}`}
                            fill="none"
                            stroke={stroke}
                            strokeWidth={isActive ? 1.8 : 1.35}
                            strokeLinecap="round"
                          />
                          <circle cx={cfX} cy={g.y1} r={2.2} fill={stroke} />

                          {/* One-side bars (|| at referenced PK) */}
                          <line
                            x1={barX}
                            y1={g.y2 - 5.5}
                            x2={barX}
                            y2={g.y2 + 5.5}
                            stroke={stroke}
                            strokeWidth={isActive ? 1.9 : 1.4}
                            strokeLinecap="round"
                          />
                          <line
                            x1={bar2X}
                            y1={g.y2 - 4}
                            x2={bar2X}
                            y2={g.y2 + 4}
                            stroke={stroke}
                            strokeWidth={isActive ? 1.5 : 1.1}
                            strokeLinecap="round"
                          />

                          {/* Floating midpoint relation pill when active */}
                          {isActive && (
                            <g transform={`translate(${g.midX}, ${g.midY})`}>
                              <rect
                                x={-64}
                                y={-11}
                                width={128}
                                height={22}
                                rx={4}
                                fill="var(--surface-card)"
                                stroke="var(--terminal-green)"
                                strokeWidth={1}
                              />
                              <text
                                x={0}
                                y={3.5}
                                textAnchor="middle"
                                fontSize={9.5}
                                fontFamily="Geist Mono Variable, monospace"
                                fill="var(--terminal-green)"
                              >
                                {edge.fromColumn} → {edge.toColumn}
                              </text>
                            </g>
                          )}
                        </g>
                      )
                    })}
                  </svg>

                  {/* Draggable Table Cards */}
                  {graph.nodes.map((node) => {
                    const pos = positions[node.id] ?? { x: 56, y: 56 }
                    const isSelected = selectedId === node.id
                    const isHovered = hoveredId === node.id
                    const isDimmedBySearch = matchedIds !== null && !matchedIds.has(node.id)
                    const isDimmedByFocus =
                      connectedToFocus !== null && !connectedToFocus.has(node.id)
                    const visibleCols = getVisibleColumns(node, keysOnly)
                    const hiddenCols = node.columns.length - visibleCols.length
                    const relCount = graph.edges.filter(
                      (e) => e.from === node.id || e.to === node.id,
                    ).length

                    return (
                      <div
                        key={node.id}
                        data-er-node="true"
                        onMouseEnter={() => setHoveredId(node.id)}
                        onMouseLeave={() => setHoveredId(null)}
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedId(node.id)
                        }}
                        style={{
                          left: pos.x,
                          top: pos.y,
                          width: NODE_WIDTH,
                        }}
                        className={cn(
                          "card-ring absolute rounded-[6px] bg-card transition-opacity duration-150",
                          isSelected && "ring-2 ring-ink",
                          !isSelected && isHovered && "ring-1 ring-ink/50",
                          (isDimmedBySearch || isDimmedByFocus) && "opacity-30",
                        )}
                      >
                        {/* Header / Drag Handle */}
                        <div
                          onPointerDown={(e) => {
                            if ((e.target as HTMLElement).closest("button")) return
                            e.stopPropagation()
                            setSelectedId(node.id)
                            dragNodeRef.current = {
                              nodeId: node.id,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              origX: pos.x,
                              origY: pos.y,
                            }
                          }}
                          className={cn(
                            "flex h-[50px] cursor-grab items-center justify-between gap-2 rounded-t-[6px] border-b border-hairline px-3 active:cursor-grabbing",
                            isSelected ? "bg-inverted text-inverted-fg" : "bg-canvas text-ink",
                          )}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-mono text-[12px] font-medium">
                              <span className={isSelected ? "opacity-65" : "text-ink-muted"}>
                                {node.schema}.
                              </span>
                              {node.name}
                            </p>
                            <p
                              className={cn(
                                "mt-0.5 font-mono text-[10px] tabular-nums",
                                isSelected ? "opacity-75" : "text-ink-muted",
                              )}
                            >
                              ~{formatCount(node.rowEstimate)} rows · {formatBytes(node.totalBytes)}
                              {relCount > 0 ? ` · ${relCount} rel` : ""}
                            </p>
                          </div>

                          <button
                            type="button"
                            title={`Browse ${node.id}`}
                            aria-label={`Browse ${node.id}`}
                            onClick={() =>
                              navigate(
                                `/tables?schema=${encodeURIComponent(node.schema)}&table=${encodeURIComponent(node.name)}`,
                              )
                            }
                            className={cn(
                              "flex size-6 shrink-0 items-center justify-center rounded-[4px] transition-colors",
                              isSelected
                                ? "text-inverted-fg/80 hover:bg-card/15 hover:text-inverted-fg"
                                : "text-ink-muted hover:bg-subtle hover:text-ink",
                            )}
                          >
                            <ExternalLink className="size-3" strokeWidth={1.7} />
                          </button>
                        </div>

                        {/* Columns */}
                        <ul className="py-1 font-mono text-[11px]">
                          {visibleCols.map((col) => (
                            <li
                              key={col.name}
                              className={cn(
                                "flex h-[27px] items-center justify-between gap-2 px-3 transition-colors hover:bg-subtle/60",
                                col.isForeignKey && "bg-terminal-green-bg/40",
                              )}
                            >
                              <span className="flex min-w-0 items-center gap-1.5 truncate text-ink">
                                {col.isPrimaryKey ? (
                                  <KeyRound
                                    className="size-3 shrink-0 text-ink"
                                    strokeWidth={1.9}
                                  />
                                ) : col.isForeignKey ? (
                                  <Link2
                                    className="size-3 shrink-0 text-terminal-green"
                                    strokeWidth={1.9}
                                  />
                                ) : (
                                  <span
                                    className={cn(
                                      "size-1.5 shrink-0 rounded-full",
                                      col.nullable ? "border border-ink-subtle" : "bg-ink-subtle",
                                    )}
                                  />
                                )}
                                <span
                                  className={cn(
                                    "truncate",
                                    col.isPrimaryKey && "font-medium",
                                  )}
                                >
                                  {col.name}
                                </span>
                              </span>
                              <span className="shrink-0 text-[10px] text-ink-muted">
                                {col.type}
                                {col.nullable ? "?" : ""}
                              </span>
                            </li>
                          ))}
                          {hiddenCols > 0 && (
                            <li className="px-3 py-1 text-[10px] text-ink-subtle">
                              +{hiddenCols} more column{hiddenCols === 1 ? "" : "s"} (click to
                              inspect)
                            </li>
                          )}
                        </ul>
                      </div>
                    )
                  })}
                </div>

                {/* Bottom-Left Legend Overlay */}
                <div className="card-ring pointer-events-none absolute bottom-3 left-3 z-20 hidden items-center gap-3 rounded-[6px] bg-card/95 px-3 py-1.5 font-mono text-[10px] text-ink-muted backdrop-blur-sm sm:flex">
                  <span className="inline-flex items-center gap-1 text-ink">
                    <KeyRound className="size-3" /> PK
                  </span>
                  <span className="inline-flex items-center gap-1 text-terminal-green">
                    <Link2 className="size-3" /> FK (1 — *)
                  </span>
                  <span className="text-hairline-strong">|</span>
                  <span>
                    {graph.nodes.length} tables · {graph.edges.length} relations
                  </span>
                  <span className="text-hairline-strong">|</span>
                  <span>Drag canvas to pan · Scroll to zoom</span>
                </div>

                {/* Bottom-Right Mini-Map */}
                {graph.nodes.length > 1 && (
                  <div className="card-ring absolute bottom-3 right-3 z-20 hidden overflow-hidden rounded-[6px] bg-card/95 p-1.5 backdrop-blur-sm md:block">
                    <svg
                      width={144}
                      height={92}
                      viewBox={`${worldBounds.minX} ${worldBounds.minY} ${worldBounds.width} ${worldBounds.height}`}
                      className="block"
                    >
                      {graph.edges.map((e) => {
                        const fp = positions[e.from]
                        const tp = positions[e.to]
                        if (!fp || !tp) return null
                        return (
                          <line
                            key={e.id}
                            x1={fp.x + NODE_WIDTH / 2}
                            y1={fp.y + 30}
                            x2={tp.x + NODE_WIDTH / 2}
                            y2={tp.y + 30}
                            stroke="var(--terminal-green)"
                            strokeOpacity={0.55}
                            strokeWidth={Math.max(4, worldBounds.width / 160)}
                          />
                        )
                      })}
                      {graph.nodes.map((n) => {
                        const p = positions[n.id] ?? { x: 56, y: 56 }
                        const h = computeNodeHeight(n, keysOnly)
                        const active = selectedId === n.id
                        return (
                          <rect
                            key={n.id}
                            x={p.x}
                            y={p.y}
                            width={NODE_WIDTH}
                            height={h}
                            rx={12}
                            fill={active ? "var(--text-primary)" : "var(--border-strong)"}
                            className="cursor-pointer"
                            onClick={(e) => {
                              e.stopPropagation()
                              focusAndCenter(n.id)
                            }}
                          />
                        )
                      })}
                    </svg>
                  </div>
                )}
              </div>

              {/* Selected Table Inspector Side Panel */}
              {selectedNode && (
                <aside className="flex w-[300px] shrink-0 flex-col border-l border-hairline bg-card">
                  <div className="flex items-start justify-between gap-2 border-b border-hairline bg-canvas px-4 py-3.5">
                    <div className="min-w-0">
                      <p className="eyebrow text-ink-muted">TABLE INSPECTOR</p>
                      <h3 className="mt-0.5 truncate font-mono text-[14px] font-medium text-ink">
                        {selectedNode.schema}.{selectedNode.name}
                      </h3>
                      <p className="mt-0.5 font-mono text-[11px] text-ink-muted tabular-nums">
                        ~{formatCount(selectedNode.rowEstimate)} rows ·{" "}
                        {formatBytes(selectedNode.totalBytes)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      aria-label="Close inspector"
                      className="flex size-7 shrink-0 items-center justify-center rounded-[4px] text-ink-muted hover:bg-subtle hover:text-ink"
                    >
                      <X className="size-4" />
                    </button>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-hairline px-4 py-2.5">
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() =>
                        navigate(
                          `/tables?schema=${encodeURIComponent(selectedNode.schema)}&table=${encodeURIComponent(selectedNode.name)}`,
                        )
                      }
                    >
                      <Table2 className="size-3" />
                      <span>Browse</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        navigate(
                          `/sql?sql=${encodeURIComponent(`SELECT * FROM "${selectedNode.schema}"."${selectedNode.name}" LIMIT 100;`)}`,
                        )
                      }
                    >
                      <TerminalSquare className="size-3" />
                      <span>Query</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => {
                        void navigator.clipboard.writeText(
                          buildTableDdl(selectedNode, graph.edges),
                        )
                        toast.success(`Copied DDL for ${selectedNode.name}`)
                      }}
                    >
                      <Copy className="size-3" />
                      <span>DDL</span>
                    </Button>
                  </div>

                  <div className="flex-1 space-y-4 overflow-y-auto p-4">
                    {/* Relations */}
                    {(selectedOutgoing.length > 0 || selectedIncoming.length > 0) && (
                      <div className="space-y-2">
                        <p className="eyebrow text-ink-muted">
                          RELATIONS ({selectedOutgoing.length + selectedIncoming.length})
                        </p>
                        <ul className="space-y-1.5 font-mono text-[11px]">
                          {selectedOutgoing.map((e) => (
                            <li key={e.id}>
                              <button
                                type="button"
                                onClick={() => focusAndCenter(e.to)}
                                className="ghost-ring flex w-full items-center justify-between gap-2 rounded-[4px] bg-canvas px-2.5 py-1.5 text-left hover:bg-subtle"
                              >
                                <span className="truncate text-ink">
                                  {e.fromColumn} →{" "}
                                  <span className="text-terminal-green">{e.to}</span>
                                </span>
                                <ArrowRight className="size-3 shrink-0 text-ink-muted" />
                              </button>
                            </li>
                          ))}
                          {selectedIncoming.map((e) => (
                            <li key={e.id}>
                              <button
                                type="button"
                                onClick={() => focusAndCenter(e.from)}
                                className="ghost-ring flex w-full items-center justify-between gap-2 rounded-[4px] bg-canvas px-2.5 py-1.5 text-left hover:bg-subtle"
                              >
                                <span className="truncate text-ink-secondary">
                                  <span className="text-ink">{e.from}</span>.{e.fromColumn}
                                </span>
                                <ArrowRight className="size-3 shrink-0 text-ink-muted" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Full Columns List */}
                    <div>
                      <p className="eyebrow mb-2 text-ink-muted">
                        COLUMNS ({selectedNode.columns.length})
                      </p>
                      <ul className="divide-y divide-hairline rounded-[6px] border border-hairline font-mono text-[11px]">
                        {selectedNode.columns.map((c) => (
                          <li
                            key={c.name}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                          >
                            <span className="flex min-w-0 items-center gap-1.5 truncate text-ink">
                              {c.isPrimaryKey && <KeyRound className="size-3 shrink-0" />}
                              {!c.isPrimaryKey && c.isForeignKey && (
                                <Link2 className="size-3 shrink-0 text-terminal-green" />
                              )}
                              <span className="truncate">{c.name}</span>
                            </span>
                            <span className="shrink-0 text-[10px] text-ink-muted">
                              {c.type}
                              {c.nullable ? "?" : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </aside>
              )}
            </div>
          )}
        </Card>
      ) : advisor ? (
        /* Health Advisor Tab */
        <div className="grid gap-4 md:grid-cols-[280px_minmax(0,1fr)]">
          <Card className="flex flex-col justify-between p-5">
            <div>
              <p className="eyebrow text-ink-muted">DATABASE HEALTH SCORE</p>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-[48px] font-[450] leading-none tracking-[-0.05em] text-ink tabular-nums">
                  {advisor.score}
                </span>
                <span className="font-mono text-[14px] text-ink-muted">/ 100</span>
              </div>
              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                <div
                  className={cn(
                    "h-full",
                    advisor.score >= 85
                      ? "bg-terminal-green"
                      : advisor.score >= 60
                        ? "bg-ink"
                        : "bg-danger",
                  )}
                  style={{ width: `${advisor.score}%` }}
                />
              </div>
            </div>
            <p className="mt-4 font-mono text-[11px] text-ink-muted">
              {warnCount === 0
                ? "✓ All catalog checks passed"
                : `${warnCount} recommendation(s) to review`}
            </p>
          </Card>

          <Card className="divide-y divide-hairline overflow-hidden">
            {advisor.checks.map((check) => (
              <div
                key={check.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  {check.severity === "ok" ? (
                    <CheckCircle2
                      className="mt-0.5 size-4 shrink-0 text-terminal-green"
                      strokeWidth={1.7}
                    />
                  ) : check.severity === "critical" ? (
                    <ShieldAlert
                      className="mt-0.5 size-4 shrink-0 text-danger"
                      strokeWidth={1.7}
                    />
                  ) : (
                    <AlertTriangle
                      className="mt-0.5 size-4 shrink-0 text-ink"
                      strokeWidth={1.7}
                    />
                  )}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[14px] font-medium text-ink">{check.title}</p>
                      <Badge
                        variant={
                          check.severity === "ok"
                            ? "green"
                            : check.severity === "critical"
                              ? "danger"
                              : "neutral"
                        }
                      >
                        {check.category}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[13px] leading-[1.45] text-ink-secondary">
                      {check.detail}
                    </p>
                  </div>
                </div>

                {check.sql && (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => navigate(`/sql?sql=${encodeURIComponent(check.sql!)}`)}
                  >
                    <TerminalSquare className="size-3" strokeWidth={1.6} />
                    <span>Inspect SQL</span>
                  </Button>
                )}
              </div>
            ))}
          </Card>
        </div>
      ) : null}
    </div>
  )
}
