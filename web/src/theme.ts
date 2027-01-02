import { useSyncExternalStore } from 'react'

export const THEMES = [
  { id: 'night', name: 'Night', about: 'Dark blue' },
  { id: 'forest', name: 'Forest', about: 'Dark green' },
  { id: 'ember', name: 'Ember', about: 'Dark brown' },
  { id: 'day', name: 'Day', about: 'White' },
  { id: 'mint', name: 'Mint', about: 'Light green' },
] as const
export type Theme = (typeof THEMES)[number]['id']

const listeners = new Set<() => void>()
const current = () => (document.documentElement.dataset.theme ?? 'night') as Theme

/** before the first paint, so the page never flashes in other colours */
export function loadTheme() {
  const saved = localStorage.getItem('theme')
  document.documentElement.dataset.theme = THEMES.some((t) => t.id === saved) ? saved! : 'night'
}

export function setTheme(t: Theme) {
  localStorage.setItem('theme', t)
  document.documentElement.dataset.theme = t
  listeners.forEach((l) => l())
}

export function onTheme(l: () => void) {
  listeners.add(l)
  return () => void listeners.delete(l)
}

export const useTheme = () => useSyncExternalStore(onTheme, current)

/** the same colours for the real terminal, which draws itself and cannot read the page's styles */
export function terminalColors() {
  const css = getComputedStyle(document.documentElement)
  const c = (name: string) => css.getPropertyValue(`--color-${name}`).trim()
  return {
    background: c('term'), foreground: c('ink'), cursor: c('ink'), cursorAccent: c('term'), selectionBackground: c('line'),
    red: c('bad'), brightRed: c('bad'), green: c('ok'), brightGreen: c('ok'), yellow: c('amber'), brightYellow: c('amber'), blue: c('link'), brightBlue: c('link'),
    // greys: for the quiet text, and for the bar behind your own messages
    brightBlack: c('muted'), white: c('line'), brightWhite: c('panel2'),
  }
}
