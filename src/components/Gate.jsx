import { useState, useRef, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import './Gate.css'

const PROMPT = "You don't owe me anything for opening this — it's already yours, "

export default function Gate({ onUnlock }) {
  const [phase, setPhase] = useState('pre') // pre -> cursor -> typing -> waiting -> wrong -> success -> dissolving
  const [typedPrompt, setTypedPrompt] = useState('')
  const [inputValue, setInputValue] = useState('')
  const [checking, setChecking] = useState(false)
  const [fullLine, setFullLine] = useState('')

  // generated once on mount, never regenerated — prevents the "jumping stars"
  // bug where re-renders during typing kept reassigning new random positions
  const [specks] = useState(() =>
    Array.from({ length: 40 }).map(() => ({
      size: 0.5 + Math.random() * 1.4,
      left: Math.random() * 100,
      top: Math.random() * 100,
      delay: Math.random() * 5,
    }))
  )

  const inputRef = useRef(null)
  const lineRef = useRef(null)
  const dispRef = useRef(null)
  const blurRef = useRef(null)
  const reducedMotion = useRef(
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  useEffect(() => {
    let cancelled = false
    async function run() {
      await sleep(reducedMotion.current ? 200 : 1600)
      if (cancelled) return
      setPhase('cursor')
      await sleep(reducedMotion.current ? 100 : 1400)
      if (cancelled) return
      setPhase('typing')
      for (let i = 0; i < PROMPT.length; i++) {
        if (cancelled) return
        setTypedPrompt(PROMPT.slice(0, i + 1))
        const isPunct = /[,.]/.test(PROMPT[i])
        await sleep(reducedMotion.current ? 8 : isPunct ? 220 : 45 + Math.random() * 55)
      }
      if (cancelled) return
      setPhase('waiting')
    }
    run()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (phase === 'waiting' && inputRef.current) {
      inputRef.current.focus()
    }
  }, [phase])

  async function handleKeyDown(e) {
    if (e.key === 'Enter' && inputValue.trim().length && !checking) {
      setChecking(true)
      const { data, error } = await supabase.rpc('verify_gate', {
        guess: inputValue.trim(),
      })
      setChecking(false)
      if (!error && data === true) {
        await handleSuccess()
      } else {
        await handleWrong()
      }
    }
  }

  async function handleWrong() {
    setPhase('wrong')
    await sleep(650)
    setInputValue('')
    setPhase('waiting')
    inputRef.current?.focus()
  }

  async function handleSuccess() {
    const completed = PROMPT + inputValue.trim() + '.'
    setFullLine(completed)
    setPhase('success')
    await sleep(reducedMotion.current ? 200 : 1600)

    setPhase('dissolving')

    if (!reducedMotion.current && lineRef.current) {
      const duration = 2200
      const t0 = performance.now()
      const animate = (t) => {
        const p = Math.min(1, (t - t0) / duration)
        const eased = 1 - Math.pow(1 - p, 2)
        if (dispRef.current) dispRef.current.setAttribute('scale', (eased * 220).toFixed(1))
        if (blurRef.current) blurRef.current.setAttribute('stdDeviation', (eased * 10).toFixed(2))
        if (p < 1) requestAnimationFrame(animate)
      }
      requestAnimationFrame(animate)
      await sleep(duration + 300)
    } else {
      await sleep(150)
    }

    // hand off to the real Field component — Gate's job ends here
    onUnlock?.()
  }

  return (
    <div className="gate-scene">
      <svg width="0" height="0" style={{ position: 'absolute' }}>
        <filter id="dissolve" x="-60%" y="-60%" width="220%" height="220%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.012 0.1" numOctaves="2" seed="7" result="noise" />
          <feDisplacementMap ref={dispRef} in="SourceGraphic" in2="noise" scale="0" xChannelSelector="R" yChannelSelector="G" result="displaced" />
          <feGaussianBlur ref={blurRef} in="displaced" stdDeviation="0" />
        </filter>
      </svg>

      <div className="gate-ambient">
        {specks.map((s, i) => (
          <div
            key={i}
            className="gate-speck"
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

      <div className="gate-line-wrap">
        <span
          ref={lineRef}
          className="gate-line"
          style={phase === 'dissolving' ? { filter: 'url(#dissolve)', opacity: 0, letterSpacing: '0.15em', transition: 'opacity 2.2s ease, letter-spacing 2.2s ease' } : undefined}
        >
          {phase === 'success' || phase === 'dissolving' ? fullLine : typedPrompt}
        </span>

        {phase === 'cursor' && <span className="gate-cursor show" />}

        {(phase === 'typing' || phase === 'waiting' || phase === 'wrong') && (
          <input
            ref={inputRef}
            className={`gate-input ${inputValue ? '' : 'ghost'} ${phase === 'wrong' ? 'fade-out' : ''}`}
            style={{ display: phase === 'typing' ? 'none' : 'inline-block', width: `${Math.max(10, inputValue.length + 1)}ch` }}
            value={inputValue}
            placeholder="your name"
            autoComplete="off"
            spellCheck="false"
            disabled={checking || phase === 'wrong'}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
          />
        )}

        <div className={`gate-try-again ${phase === 'wrong' ? 'show' : ''}`}>try again</div>
      </div>
    </div>
  )
}
