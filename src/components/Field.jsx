import { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { getYouTubeId, getThumbnailUrl, getEmbedUrl } from '../lib/youtube'
import './Field.css'

const MIN_DIST = 90
const MARGIN = 60
const WATCHED_KEY = 'polaris-watched-reels'

// physics tuning — small, slow, and damped so it reads as "alive" rather
// than jittery. Repulsion keeps points from overlapping when they drift
// close; the spring keeps each one loosely near its assigned spot so the
// field stays readable instead of collapsing into a random cloud over time.
const REPEL_RADIUS = 58
const REPEL_STRENGTH = 700
const SPRING_K = 0.018
const DAMPING = 0.9
const JITTER = 5
const DT = 0.55

function getWatchedSet() {
  try {
    const raw = localStorage.getItem(WATCHED_KEY)
    return new Set(raw ? JSON.parse(raw) : [])
  } catch {
    return new Set()
  }
}

function layoutItems(items, width, height) {
  const points = []
  items.forEach((it) => {
    let placed = false
    let x, y
    for (let attempt = 0; attempt < 40 && !placed; attempt++) {
      x = MARGIN + Math.random() * (width - MARGIN * 2)
      y = MARGIN + Math.random() * (height - MARGIN * 2)
      const tooClose = points.some((p) => Math.hypot(p.x - x, p.y - y) < MIN_DIST)
      if (!tooClose) placed = true
    }
    points.push({ ...it, x, y, revealDelay: 0.5 + Math.random() * 1.3 })
  })
  return points
}

function nearestSiblingMap(items) {
  const map = {}
  items.forEach((f) => {
    let nearest = null
    let bestDiff = Infinity
    items.forEach((g) => {
      if (g.id === f.id) return
      const diff = Math.abs(new Date(f.created_at) - new Date(g.created_at))
      if (diff < bestDiff) {
        bestDiff = diff
        nearest = g.id
      }
    })
    if (nearest) map[f.id] = nearest
  })
  return map
}

export default function Field() {
  const [fragments, setFragments] = useState([])
  const [reels, setReels] = useState([])
  const [loading, setLoading] = useState(true)
  const [openId, setOpenId] = useState(null)
  const [typedContent, setTypedContent] = useState('')
  const [dims, setDims] = useState({ width: 900, height: 900 })
  const [watched, setWatched] = useState(() => getWatchedSet())
  const [hoverReel, setHoverReel] = useState(null)

  const pointRefs = useRef({}) // id -> DOM node, for direct transform writes
  const physicsRef = useRef([]) // mutable simulation state, bypasses React

  const [specks] = useState(() =>
    Array.from({ length: 50 }).map(() => ({
      size: 0.5 + Math.random() * 1.4,
      left: Math.random() * 100,
      top: Math.random() * 100,
      delay: Math.random() * 5,
    }))
  )

  useEffect(() => {
    async function load() {
      const [fragRes, reelRes] = await Promise.all([
        supabase.from('fragments').select('id, content, created_at').eq('archived', false).order('created_at', { ascending: true }),
        supabase.from('reels').select('id, youtube_url, caption, created_at').eq('archived', false).order('created_at', { ascending: true }),
      ])
      if (!fragRes.error && fragRes.data) setFragments(fragRes.data)
      if (!reelRes.error && reelRes.data) setReels(reelRes.data)
      setLoading(false)
    }
    load()
  }, [])

  const items = useMemo(() => {
    const fragItems = fragments.map((f) => ({ ...f, type: 'fragment' }))
    const reelItems = reels.map((r) => ({ ...r, type: 'reel', videoId: getYouTubeId(r.youtube_url) }))
    return [...fragItems, ...reelItems]
  }, [fragments, reels])

  useEffect(() => {
    function updateDims() {
      const width = window.innerWidth
      const rows = Math.max(1, Math.ceil(items.length / 3))
      const height = Math.max(window.innerHeight, rows * 220)
      setDims({ width, height })
    }
    updateDims()
    window.addEventListener('resize', updateDims)
    return () => window.removeEventListener('resize', updateDims)
  }, [items.length])

  const points = useMemo(() => layoutItems(items, dims.width, dims.height), [items, dims])
  const siblingMap = useMemo(() => nearestSiblingMap(items), [items])
  const namePoint = { x: dims.width / 2, y: 140 }

  // initialize physics state whenever the layout changes, then run the loop
  useEffect(() => {
    physicsRef.current = points.map((p) => ({ id: p.id, x: p.x, y: p.y, vx: 0, vy: 0, ox: p.x, oy: p.y }))

    let raf
    let running = true

    function step() {
      if (!running) return
      const state = physicsRef.current
      const n = state.length

      for (let i = 0; i < n; i++) {
        const p = state[i]
        let fx = 0
        let fy = 0

        for (let j = 0; j < n; j++) {
          if (i === j) continue
          const q = state[j]
          const dx = p.x - q.x
          const dy = p.y - q.y
          const distSq = dx * dx + dy * dy
          if (distSq < REPEL_RADIUS * REPEL_RADIUS) {
            const dist = Math.sqrt(distSq) || 0.001
            const force = REPEL_STRENGTH / (distSq || 1)
            fx += (dx / dist) * force
            fy += (dy / dist) * force
          }
        }

        // gently avoid the fixed anchor star too
        const adx = p.x - namePoint.x
        const ady = p.y - namePoint.y
        const adistSq = adx * adx + ady * ady
        if (adistSq < REPEL_RADIUS * REPEL_RADIUS * 2) {
          const adist = Math.sqrt(adistSq) || 0.001
          const force = REPEL_STRENGTH / (adistSq || 1)
          fx += (adx / adist) * force
          fy += (ady / adist) * force
        }

        // weak spring back toward its assigned home — keeps the field
        // readable instead of drifting into a shapeless cloud over time
        fx += (p.ox - p.x) * SPRING_K
        fy += (p.oy - p.y) * SPRING_K

        // small continuous random wander
        fx += (Math.random() - 0.5) * JITTER
        fy += (Math.random() - 0.5) * JITTER

        p.vx = (p.vx + fx * DT) * DAMPING
        p.vy = (p.vy + fy * DT) * DAMPING
        p.x += p.vx * DT
        p.y += p.vy * DT

        const el = pointRefs.current[p.id]
        if (el) {
          el.style.transform = `translate(${(p.x - p.ox).toFixed(1)}px, ${(p.y - p.oy).toFixed(1)}px)`
        }
      }

      raf = requestAnimationFrame(step)
    }

    raf = requestAnimationFrame(step)
    return () => {
      running = false
      cancelAnimationFrame(raf)
    }
  }, [points])

  useEffect(() => {
    if (openId == null) {
      setTypedContent('')
      return
    }
    const item = items.find((i) => i.id === openId)
    if (!item || item.type !== 'fragment') return
    let cancelled = false
    setTypedContent('')
    async function type() {
      for (let i = 0; i < item.content.length; i++) {
        if (cancelled) return
        setTypedContent(item.content.slice(0, i + 1))
        await new Promise((r) => setTimeout(r, 18 + Math.random() * 20))
      }
    }
    type()
    return () => {
      cancelled = true
    }
  }, [openId, items])

  function openItem(id, type) {
    const next = openId === id ? null : id
    setOpenId(next)
    if (next && type === 'reel') {
      setWatched((prev) => {
        if (prev.has(id)) return prev
        const updated = new Set(prev)
        updated.add(id)
        localStorage.setItem(WATCHED_KEY, JSON.stringify([...updated]))
        return updated
      })
    }
    setHoverReel(null)
  }

  const openItemData = items.find((i) => i.id === openId)
  const siblingId = openId != null ? siblingMap[openId] : null
  const siblingPoint = siblingId != null ? points.find((p) => p.id === siblingId) : null
  const openPoint = openId != null ? points.find((p) => p.id === openId) : null

  return (
    <div className="field-scene">
      <div className="field-ambient">
        {specks.map((s, i) => (
          <div
            key={i}
            className="field-speck"
            style={{
              width: `${s.size}px`,
              height: `${s.size}px`,
              left: `${s.left}%`,
              top: `${s.top}%`,
              animationDelay: `${s.delay}s`,
            }}
          />
        ))}
      </div>

      <div className="field-scroll">
        <div
          className="field-canvas field-canvas-enter"
          style={{ width: dims.width, height: dims.height, transformOrigin: `${namePoint.x}px ${namePoint.y}px` }}
        >
          <svg className="field-lines" width={dims.width} height={dims.height}>
            {openPoint && siblingPoint && (
              <line x1={openPoint.x} y1={openPoint.y} x2={siblingPoint.x} y2={siblingPoint.y} stroke="rgba(228,201,137,0.35)" strokeWidth="1" />
            )}
          </svg>

          <div className="field-point-wrap name-point-wrap" style={{ left: namePoint.x, top: namePoint.y }}>
            <div className="field-point name-point" />
          </div>

          {points.map((p) => {
            const isReel = p.type === 'reel'
            const isNew = isReel && !watched.has(p.id)
            return (
              <div
                key={p.id}
                className="field-point-enter"
                style={{ left: p.x, top: p.y, animationDelay: `${p.revealDelay}s` }}
                onMouseEnter={() => isReel && p.videoId && setHoverReel({ id: p.id, x: p.x, y: p.y, videoId: p.videoId })}
                onMouseLeave={() => setHoverReel((h) => (h && h.id === p.id ? null : h))}
              >
                <div className="field-point-wrap" ref={(el) => { if (el) pointRefs.current[p.id] = el }}>
                  {isNew && <div className="field-new-ring" />}
                  <button
                    className={`field-point ${isReel ? 'reel' : ''} ${openId === p.id ? 'active' : ''} ${
                      openId != null && openId !== p.id ? 'dimmed' : ''
                    }`}
                    onClick={() => openItem(p.id, p.type)}
                    aria-label={isReel ? 'reel' : 'fragment'}
                  />
                </div>
              </div>
            )
          })}

          {!loading && items.length === 0 && (
            <div className="field-empty" style={{ left: dims.width / 2, top: dims.height / 2 }}>
              more will find their way here
            </div>
          )}
        </div>
      </div>

      {hoverReel && (
        <div className="field-hover-preview" style={{ left: hoverReel.x, top: hoverReel.y }}>
          <img src={getThumbnailUrl(hoverReel.videoId)} alt="" />
        </div>
      )}

      {openItemData && openItemData.type === 'fragment' && (
        <div className="field-overlay" onClick={() => setOpenId(null)}>
          <div className="field-card" onClick={(e) => e.stopPropagation()}>
            <p className="field-card-text">{typedContent}</p>
          </div>
        </div>
      )}

      {openItemData && openItemData.type === 'reel' && (
        <div className="field-overlay" onClick={() => setOpenId(null)}>
          <div className="field-reel-card" onClick={(e) => e.stopPropagation()}>
            {openItemData.videoId ? (
              <div className="field-reel-frame">
                <iframe src={getEmbedUrl(openItemData.videoId)} title="reel" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
              </div>
            ) : (
              <p className="field-card-text">this link couldn't be read</p>
            )}
            {openItemData.caption && <p className="field-reel-caption">{openItemData.caption}</p>}
          </div>
        </div>
      )}
    </div>
  )
}
