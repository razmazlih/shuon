import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
const palette = css.match(/:root\[data-theme='light'\]\s*\{([^}]+)\}/)?.[1] ?? ''
const colors = new Map([...palette.matchAll(/--([\w-]+):\s*(#[\da-f]{6});/gi)].map(([, key, value]) => [key, value]))

function luminance(name: string) {
  const hex = colors.get(name)
  assert.ok(hex, `missing opaque color --${name}`)
  const rgb = hex.slice(1).match(/../g)!.map(pair => Number.parseInt(pair, 16) / 255)
  return rgb.map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
    .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0)
}

test('light theme keeps key text, states and keyboard focus readable', () => {
  const checks: [string, string, number][] = [
    ['ink', 'paper', 4.5], ['muted', 'card', 4.5], ['muted', 'paper', 4.5],
    ['hero-ink', 'hero', 4.5], ['action-ink', 'action', 4.5], ['action-ink', 'action-hover', 4.5],
    ['action-ink', 'feature', 4.5], ['action-ink', 'feature-end', 4.5],
    ['green', 'tag', 4.5], ['info', 'info-tint', 4.5], ['accent', 'amber-tint', 4.5],
    ['warning-ink', 'amber-tint', 4.5], ['danger', 'danger-bg', 4.5], ['stop-ink', 'stop-fill', 4.5],
    ['focus', 'card', 3], ['focus', 'paper', 3],
  ]
  for (const [text, bg, threshold] of checks) {
    const [low, high] = [luminance(text), luminance(bg)].sort((a, b) => a - b)
    const ratio = (high + 0.05) / (low + 0.05)
    assert.ok(ratio >= threshold, `--${text} on --${bg}: ${ratio.toFixed(2)} < ${threshold}`)
  }
})
