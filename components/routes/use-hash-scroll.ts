'use client'

import { useEffect } from 'react'

// Next.js swaps tabs via soft navigation, so the browser's native anchor jump doesn't always fire.
export function useHashScroll(options: ScrollIntoViewOptions = { block: 'start' }) {
  const { block, inline } = options
  useEffect(() => {
    function jump() {
      const id = decodeURIComponent(window.location.hash.slice(1))
      if (!id) return
      requestAnimationFrame(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block, inline })
      })
    }
    jump()
    window.addEventListener('hashchange', jump)
    return () => window.removeEventListener('hashchange', jump)
  }, [block, inline])
}
