'use client'

import { useEffect } from 'react'

// Next.js swaps tabs via soft navigation, so the browser's native anchor jump doesn't always fire.
// The reading list also mounts a moment later when a bay link asks for 清單.
export function useHashScroll(options: ScrollIntoViewOptions = { block: 'start' }) {
  const { block, inline } = options
  useEffect(() => {
    let frame = 0
    let tries = 0
    function reveal(el: HTMLElement) {
      const scroller = el.closest('main')
      if (scroller && block === 'start') {
        const sticky = scroller.querySelector<HTMLElement>('[data-reading-sticky]')
        const bandTop = sticky?.getBoundingClientRect().bottom ?? scroller.getBoundingClientRect().top
        const delta = el.getBoundingClientRect().top - bandTop - 8
        if (Math.abs(delta) > 1) scroller.scrollBy({ top: delta, behavior: 'auto' })
        return
      }
      el.scrollIntoView({ behavior: 'auto', block, inline })
    }
    function jump() {
      const id = decodeURIComponent(window.location.hash.slice(1))
      if (!id) return
      cancelAnimationFrame(frame)
      tries = 0
      const attempt = () => {
        const el = document.getElementById(id)
        if (el) {
          reveal(el)
          return
        }
        if (tries++ < 40) frame = requestAnimationFrame(attempt)
      }
      frame = requestAnimationFrame(attempt)
    }
    jump()
    window.addEventListener('hashchange', jump)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('hashchange', jump)
    }
  }, [block, inline])
}
