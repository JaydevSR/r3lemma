/// <reference types="vite/client" />
// Vite inlines these small SVGs into the bundle, so both apps load them offline.
import light from '../assets/brand/lapis/mark.svg'
import dark from '../assets/brand/lapis/mark-on-dark.svg'
import wordmark from '../assets/brand/lapis/r3lemma.svg'
import wordmarkOnDark from '../assets/brand/lapis/r3lemma-on-dark.svg'

export const mark = (theme: string) => (theme === 'light' ? light : dark)
export const logo = (theme: string) => (theme === 'light' ? wordmark : wordmarkOnDark)
