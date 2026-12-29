#!/usr/bin/env node
// Regenerate the local README badge SVGs under docs/assets/badges.
//
// README.md and README-zh-CN.md reference these checked-in files through absolute
// raw.githubusercontent.com URLs, so the badge bar renders on both GitHub and
// npmjs.com (npm does not resolve repo-relative image paths) and never depends on
// a third-party badge host.  Dynamic values (npm version, GitHub stars) are
// fetched from badgen.net when this script runs; rendering does not need badgen.
//
// Usage:
//   node scripts/sync-badges.mjs           # refresh local SVGs (writes changes)
//   node scripts/sync-badges.mjs --check   # exit 1 when a badge is missing, invalid or stale
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const BADGE_DIR = 'docs/assets/badges'
export const REPO_SLUG = 'dengzhiheng666/dsh-data-studio'
export const TESTS_COUNT = 218

const CHECK = process.argv.includes('--check')

export function dshSeriesFromEngines(engines) {
  const match = /(\d+)\.(\d+)/.exec(String(engines?.dsh || ''))
  if (!match) throw new Error(`Cannot derive the DSH badge series from engines.dsh: ${JSON.stringify(engines?.dsh)}`)
  return `${match[1]}.${match[2]}.x`
}

export function badgeDefinitions(pkg, testsCount = TESTS_COUNT) {
  return [
    {
      file: 'npm.svg',
      url: 'https://badgen.net/npm/v/dsh-data-studio?color=CB3837&icon=npm',
      dynamic: true,
      titlePattern: /^npm: v\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/,
    },
    {
      file: 'tests.svg',
      url: `https://badgen.net/badge/tests/${encodeURIComponent(`${testsCount} passing`)}/16A34A`,
      title: `tests: ${testsCount} passing`,
    },
    {
      file: 'license.svg',
      url: `https://badgen.net/badge/license/${encodeURIComponent(String(pkg.license || ''))}/2563EB`,
      title: `license: ${pkg.license}`,
    },
    {
      file: 'dsh.svg',
      url: `https://badgen.net/badge/DeepSeek%20Harness/${encodeURIComponent(dshSeriesFromEngines(pkg.engines))}/0F766E`,
      title: `DeepSeek Harness: ${dshSeriesFromEngines(pkg.engines)}`,
    },
    {
      file: 'stars.svg',
      url: `https://badgen.net/github/stars/${REPO_SLUG}?color=0F766E&icon=github`,
      dynamic: true,
      titlePattern: /^stars: [\d.,]+k?$/i,
    },
    {
      file: 'architecture.svg',
      url: 'https://badgen.net/badge/architecture/explorer/0F766E',
      title: 'architecture: explorer',
    },
  ]
}

export function svgTitle(svg) {
  const match = /<title>([\s\S]*?)<\/title>/i.exec(String(svg || ''))
  return match ? match[1].trim() : ''
}

export function assertSafeBadgeSvg(svg, label = 'badge') {
  const text = String(svg || '').trim()
  if (!/^<svg[\s>]/i.test(text) || !/<\/svg>\s*$/i.test(text)) {
    throw new Error(`${label}: not a self-contained <svg> document`)
  }
  if (/<script\b/i.test(text) || /\son\w+\s*=/i.test(text) || /javascript:/i.test(text)) {
    throw new Error(`${label}: unexpected active content in SVG`)
  }
  return text
}

function titleMatches(definition, title) {
  if (definition.title) return title === definition.title
  return !!definition.titlePattern && definition.titlePattern.test(title)
}

async function fetchBadge(definition, attempts = 3) {
  let lastError
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetch(definition.url, {
        headers: { 'User-Agent': 'dsh-data-studio-badge-sync', Accept: 'image/svg+xml' },
        signal: AbortSignal.timeout(20000),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const svg = assertSafeBadgeSvg(await response.text(), definition.file)
      const title = svgTitle(svg)
      if (!titleMatches(definition, title)) {
        throw new Error(`unexpected badge title ${JSON.stringify(title)} (expected ${definition.title || definition.titlePattern})`)
      }
      return { svg, title }
    } catch (error) {
      lastError = error
      if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)))
    }
  }
  throw new Error(`could not fetch ${definition.url}: ${lastError?.message || lastError}`)
}

export async function syncBadges({ check = CHECK, root = ROOT, definitions, log = console.log, error = console.error } = {}) {
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
  const badges = definitions || badgeDefinitions(pkg)
  const outDir = path.join(root, BADGE_DIR)
  if (!check) await mkdir(outDir, { recursive: true })
  const failures = []
  for (const badge of badges) {
    const filePath = path.join(outDir, badge.file)
    let existing = null
    try {
      existing = await readFile(filePath, 'utf8')
    } catch {}
    const existingTitle = existing ? svgTitle(existing) : ''
    const existingValid = !!existing && titleMatches(badge, existingTitle)
    try {
      const { svg, title } = await fetchBadge(badge)
      if (existingValid && existingTitle === title && /<svg[\s>]/i.test(existing)) {
        log(`  ok       ${BADGE_DIR}/${badge.file}  (${title})`)
        continue
      }
      if (check) {
        const detail = !existing ? 'missing' : !existingValid ? `invalid/unnamed (${existingTitle || 'no title'})` : `stale (${existingTitle} -> ${title})`
        failures.push(`${BADGE_DIR}/${badge.file}: ${detail}; run "npm run badges"`)
        error(`  FAIL     ${BADGE_DIR}/${badge.file}  ${detail}`)
        continue
      }
      await writeFile(filePath, `${svg.trim()}\n`, 'utf8')
      log(`  written  ${BADGE_DIR}/${badge.file}  (${title})${existingTitle && existingTitle !== title ? `  was ${existingTitle}` : ''}`)
    } catch (err) {
      if (!check && existingValid) {
        error(`  warning  ${BADGE_DIR}/${badge.file}: ${err.message}; keeping existing ${existingTitle || 'file'}`)
        continue
      }
      failures.push(`${BADGE_DIR}/${badge.file}: ${err.message}`)
      error(`  FAIL     ${BADGE_DIR}/${badge.file}  ${err.message}`)
    }
  }
  if (failures.length) {
    error(`\n${failures.length} badge(s) need attention.`)
    return 1
  }
  log(`\nAll ${badges.length} local badges are up to date.`)
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await syncBadges()
}
