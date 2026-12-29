#!/usr/bin/env node
// README image / badge audit, render regression and CI entry point.
//
// What it verifies for README.md and README.zh-CN.md:
//   * every local image (screenshots, hero, badge SVGs) exists, is non-empty and
//     has a valid image signature;
//   * every image/media URL is either an absolute raw.githubusercontent.com URL
//     for a file in this repo (required so npmjs.com can render it) or the
//     GitHub-hosted CI badge; relative asset paths are rejected because the npm
//     registry does not resolve them;
//   * in online mode every image URL (repo raw assets + the CI badge) actually
//     loads with an image content type;
//   * both READMEs use the six checked-in local SVG badges in docs/assets/badges
//     and no third-party badge service (shields.io / badgen.net / ...) is left;
//   * local media links (full-resolution hero, demo GIF/MP4, screenshots) resolve;
//   * the README renders a single real H1 ("dsh-data-studio") and never a literal
//     "# dsh-data-studio" line (a raw-HTML block bug we hit once);
//   * online mode additionally re-renders both READMEs through GitHub's GFM
//     Markdown API and fetches every external image.
//
// Usage:
//   node scripts/check-readme.mjs            # full audit (offline + network)
//   node scripts/check-readme.mjs --offline  # structural/render checks only
//   node scripts/check-readme.mjs --json     # machine-readable summary
import { open, readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { marked } from 'marked'
import * as cheerio from 'cheerio'
import {
  BADGE_DIR,
  REPO_SLUG,
  badgeDefinitions,
  dshSeriesFromEngines,
  svgTitle,
  assertSafeBadgeSvg,
} from './sync-badges.mjs'

export { BADGE_DIR }

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const README_FILES = ['README.md', 'README.zh-CN.md']
export const EXPECTED_BADGE_FILES = ['npm.svg', 'tests.svg', 'license.svg', 'dsh.svg', 'stars.svg', 'architecture.svg']
export const REPO_URL = `https://github.com/${REPO_SLUG}`
export const BLOB_BASE = `${REPO_URL}/blob/main/`
export const RAW_BASE = `https://raw.githubusercontent.com/${REPO_SLUG}/main/`
export const CI_WORKFLOW_URL = `${REPO_URL}/actions/workflows/ci.yml`
export const CI_BADGE_URL = `${CI_WORKFLOW_URL}/badge.svg`
export const ALLOWED_EXTERNAL_IMAGES = [CI_BADGE_URL]

export const IMAGE_EXTS = new Set(['.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif'])
export const MEDIA_EXTS = new Set([...IMAGE_EXTS, '.mp4', '.webm', '.mov', '.pdf'])

export function renderReadme(markdown) {
  return marked.parse(markdown, { gfm: true, async: false })
}

export function collectReadme(markdown) {
  const html = renderReadme(markdown)
  const $ = cheerio.load(html)
  const images = []
  $('img').each((_, el) => {
    images.push({
      src: $(el).attr('src') || '',
      alt: $(el).attr('alt') || '',
      title: $(el).attr('title') || '',
    })
  })
  const links = []
  const mediaLinks = []
  $('a').each((_, el) => {
    const href = $(el).attr('href') || ''
    const entry = { href, text: $(el).text().trim() }
    links.push(entry)
    if (href && !/^(#|mailto:|tel:)/i.test(href) && /\.(?:jpe?g|png|gif|webp|svg|avif|mp4|webm|mov|pdf)(?:$|[?#])/i.test(href)) {
      mediaLinks.push(entry)
    }
  })
  const headings = $('h1').map((_, el) => $(el).text().trim()).get()
  const renderedText = $.root().text()
  const literalHashLines = renderedText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^#\s+dsh-data-studio$/.test(line))
  return { html, images, links, mediaLinks, headings, renderedText, literalHashLines }
}

export function isExternalRef(ref) {
  return /^https?:\/\//i.test(ref)
}

export function stripRef(ref) {
  return decodeURIComponent(String(ref || '').split(/[?#]/)[0])
}

export function rawLocalPath(ref) {
  const clean = stripRef(ref)
  if (!clean.startsWith(RAW_BASE)) return null
  const rel = clean.slice(RAW_BASE.length)
  if (!rel || rel.startsWith('/') || rel.includes('..') || path.isAbsolute(rel)) return null
  return rel
}

export function blobLocalPath(ref) {
  const clean = stripRef(ref)
  if (!clean.startsWith(BLOB_BASE)) return null
  const rel = clean.slice(BLOB_BASE.length)
  if (!rel || rel.startsWith('/') || rel.includes('..') || path.isAbsolute(rel)) return null
  return rel
}

export async function inspectAssetFile(absPath, allowedExts = MEDIA_EXTS) {
  let info
  try {
    info = await stat(absPath)
  } catch {
    return { ok: false, reason: 'file not found' }
  }
  if (!info.isFile()) return { ok: false, reason: 'not a regular file' }
  if (info.size === 0) return { ok: false, reason: 'file is empty' }
  const ext = path.extname(absPath).toLowerCase()
  if (!allowedExts.has(ext)) return { ok: false, reason: `unsupported extension ${ext || '(none)'}` }
  const handle = await open(absPath, 'r')
  let head
  try {
    const buffer = Buffer.alloc(512)
    const { bytesRead } = await handle.read(buffer, 0, 512, 0)
    head = buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
  const ascii = (start, end) => head.subarray(start, end).toString('ascii')
  if (ext === '.svg') {
    const text = await readFile(absPath, 'utf8')
    if (!/<svg[\s>]/i.test(text)) return { ok: false, reason: 'not a valid SVG (missing <svg>)' }
    if (!/<\/svg>\s*$/i.test(text.trim())) return { ok: false, reason: 'truncated SVG (missing </svg>)' }
    return { ok: true, kind: 'svg', bytes: info.size }
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
      ? { ok: true, kind: 'jpeg', bytes: info.size }
      : { ok: false, reason: 'invalid JPEG signature' }
  }
  if (ext === '.png') {
    const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    return head.subarray(0, 8).equals(signature)
      ? { ok: true, kind: 'png', bytes: info.size }
      : { ok: false, reason: 'invalid PNG signature' }
  }
  if (ext === '.gif') {
    const sig = ascii(0, 6)
    return sig === 'GIF87a' || sig === 'GIF89a'
      ? { ok: true, kind: 'gif', bytes: info.size }
      : { ok: false, reason: 'invalid GIF signature' }
  }
  if (ext === '.webp') {
    return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
      ? { ok: true, kind: 'webp', bytes: info.size }
      : { ok: false, reason: 'invalid WebP signature' }
  }
  if (ext === '.avif') {
    return ascii(4, 8) === 'ftyp' && /avi[fs]/.test(ascii(8, 12))
      ? { ok: true, kind: 'avif', bytes: info.size }
      : { ok: false, reason: 'invalid AVIF signature' }
  }
  if (ext === '.mp4' || ext === '.mov') {
    return ascii(4, 8) === 'ftyp'
      ? { ok: true, kind: ext.slice(1), bytes: info.size }
      : { ok: false, reason: 'missing MP4 ftyp box' }
  }
  if (ext === '.webm') {
    return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3
      ? { ok: true, kind: 'webm', bytes: info.size }
      : { ok: false, reason: 'invalid WebM/EBML signature' }
  }
  if (ext === '.pdf') {
    return ascii(0, 4) === '%PDF'
      ? { ok: true, kind: 'pdf', bytes: info.size }
      : { ok: false, reason: 'invalid PDF signature' }
  }
  return { ok: false, reason: `no validator for ${ext}` }
}

export async function inspectPlainFile(absPath) {
  let info
  try {
    info = await stat(absPath)
  } catch {
    return { ok: false, reason: 'file not found' }
  }
  if (!info.isFile()) return { ok: false, reason: 'not a regular file' }
  if (info.size === 0) return { ok: false, reason: 'file is empty' }
  return { ok: true, bytes: info.size }
}

export async function validateReadmes({ root = ROOT } = {}) {
  const errors = []
  const warnings = []
  const summaries = {}
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
  const definitions = badgeDefinitions(pkg)
  const expectedBadges = definitions.map((def) => `${BADGE_DIR}/${def.file}`)
  const expectedBadgeUrls = expectedBadges.map((badge) => `${RAW_BASE}${badge}`)
  const expectedBadgeSet = new Set(expectedBadges)

  // 1. Local badge files themselves: present, safe/valid SVG, expected labels,
  //    and no orphaned files left behind by an old badge design.
  const badgeTitles = {}
  for (const def of definitions) {
    const rel = `${BADGE_DIR}/${def.file}`
    const abs = path.join(root, rel)
    let svg
    try {
      svg = await readFile(abs, 'utf8')
    } catch {
      errors.push(`${rel}: missing local badge SVG (run "npm run badges")`)
      continue
    }
    try {
      assertSafeBadgeSvg(svg, rel)
      const title = svgTitle(svg)
      badgeTitles[rel] = title
      const titleOk = def.title ? title === def.title : !!def.titlePattern && def.titlePattern.test(title)
      if (!titleOk) {
        errors.push(`${rel}: title ${JSON.stringify(title)} does not match expected ${def.title || def.titlePattern}`)
      }
      if (def.file === 'npm.svg' && title !== `npm: v${pkg.version}`) {
        warnings.push(`${rel}: shows "${title}" but package.json is v${pkg.version}; run "npm run badges" after publishing`)
      }
    } catch (error) {
      errors.push(`${rel}: ${error.message}`)
    }
  }
  let badgeFiles = []
  try {
    badgeFiles = (await readdir(path.join(root, BADGE_DIR))).filter((name) => name.endsWith('.svg'))
  } catch {
    errors.push(`${BADGE_DIR}: badge directory is missing`)
  }
  for (const name of badgeFiles) {
    if (!expectedBadgeSet.has(`${BADGE_DIR}/${name}`)) {
      errors.push(`${BADGE_DIR}/${name}: unexpected badge SVG not produced by scripts/sync-badges.mjs`)
    }
  }

  // 2. Parse both READMEs as rendered HTML and inspect every image and media link.
  const externalImages = new Set()
  const repoAssetUrls = new Set()
  for (const readme of README_FILES) {
    let markdown
    try {
      markdown = await readFile(path.join(root, readme), 'utf8')
    } catch (error) {
      errors.push(`${readme}: ${error.message}`)
      continue
    }
    const parsed = collectReadme(markdown)
    const summary = { images: parsed.images.length, localImages: 0, externalImages: 0, badges: 0, mediaLinks: 0, links: 0 }

    if (parsed.headings.length !== 1 || parsed.headings[0] !== 'dsh-data-studio') {
      errors.push(`${readme}: expected exactly one H1 "dsh-data-studio", got ${JSON.stringify(parsed.headings)}`)
    }
    if (parsed.literalHashLines.length) {
      errors.push(`${readme}: literal "${parsed.literalHashLines[0]}" is rendered as text; keep a blank line before the heading (raw HTML blocks swallow markdown)`)
    }

    let headerBadges = []
    for (const image of parsed.images) {
      const src = image.src.trim()
      if (!src) {
        errors.push(`${readme}: <img> without src (alt=${JSON.stringify(image.alt)})`)
        continue
      }
      if (!image.alt) {
        errors.push(`${readme}: image ${src} is missing alt text`)
      }
      if (/^data:/i.test(src)) {
        errors.push(`${readme}: inline data: image is not expected (${src.slice(0, 60)}…)`)
        continue
      }
      const rawLocal = rawLocalPath(src)
      if (rawLocal) {
        summary.localImages++
        repoAssetUrls.add(src)
        const result = await inspectAssetFile(path.join(root, rawLocal), IMAGE_EXTS)
        if (!result.ok) {
          errors.push(`${readme}: repo image ${src} is broken (${result.reason})`)
          continue
        }
        if (rawLocal.startsWith(`${BADGE_DIR}/`)) {
          headerBadges.push(rawLocal)
          if (!expectedBadgeSet.has(rawLocal)) {
            errors.push(`${readme}: badge ${rawLocal} is not part of the expected local badge set (${expectedBadges.join(', ')})`)
          }
        }
        continue
      }
      if (isExternalRef(src)) {
        summary.externalImages++
        externalImages.add(src)
        if (!ALLOWED_EXTERNAL_IMAGES.includes(src)) {
          errors.push(`${readme}: external image ${src} is not allowlisted; use ${RAW_BASE}<repo path> for repo assets or the CI badge`)
        }
        continue
      }
      // Repo-relative asset paths render on GitHub but break on npmjs.com.
      errors.push(`${readme}: image ${src} uses a relative path; use ${RAW_BASE}${stripRef(src)} so it renders on both GitHub and npmjs.com`)
    }

    // 3. Header badge bar: every local badge is present, in order, with no extras.
    const uniqueBadges = [...new Set(headerBadges)]
    summary.badges = uniqueBadges.length
    if (JSON.stringify(uniqueBadges) !== JSON.stringify(expectedBadges)) {
      errors.push(`${readme}: header badges differ from the expected repo badge set/order.\n    expected: ${expectedBadgeUrls.join(', ')}\n    found:    ${uniqueBadges.map((badge) => `${RAW_BASE}${badge}`).join(', ') || '(none)'}`)
    }

    // 4. The workflow status badge must stay GitHub-hosted and point at this repo's CI.
    const ciBadges = parsed.images.filter((image) => image.src.trim() === CI_BADGE_URL)
    if (ciBadges.length !== 1) {
      errors.push(`${readme}: expected exactly one CI badge image ${CI_BADGE_URL}, found ${ciBadges.length}`)
    }
    if (!ciBadges.every((image) => image.alt)) {
      errors.push(`${readme}: CI badge is missing alt text`)
    }
    if (!parsed.links.some((link) => link.href === CI_WORKFLOW_URL)) {
      errors.push(`${readme}: CI badge should link to ${CI_WORKFLOW_URL}`)
    }

    // 5. Media links (full-resolution hero/screenshots, demo GIF/MP4) and documentation
    //    links must be absolute GitHub URLs so both GitHub and npmjs.com resolve them.
    const mediaHrefs = new Set(parsed.mediaLinks.map((link) => link.href.trim()))
    for (const link of parsed.mediaLinks) {
      const href = link.href.trim()
      const raw = rawLocalPath(href)
      const blob = blobLocalPath(href)
      if (!raw && !blob) {
        errors.push(`${readme}: media link ${href} must be a ${RAW_BASE}<repo path> or ${BLOB_BASE}<repo path> URL so it works on npmjs.com`)
        continue
      }
      const local = raw || blob
      const result = await inspectAssetFile(path.join(root, local), MEDIA_EXTS)
      if (!result.ok) {
        errors.push(`${readme}: linked media ${href} is broken (${result.reason})`)
        continue
      }
      if (raw) repoAssetUrls.add(href)
      summary.mediaLinks++
    }
    for (const link of parsed.links) {
      const href = link.href.trim()
      if (!href || /^(#|mailto:|tel:)/i.test(href) || mediaHrefs.has(href)) continue
      const raw = rawLocalPath(href)
      const blob = blobLocalPath(href)
      if (raw || blob) {
        const local = raw || blob
        const result = await inspectPlainFile(path.join(root, local))
        if (!result.ok) {
          errors.push(`${readme}: link ${href} points to a missing/invalid repo file (${result.reason})`)
        } else if (raw) {
          repoAssetUrls.add(href)
        }
        continue
      }
      if (isExternalRef(href)) continue // GitHub / npm / Pages / workflow links
      errors.push(`${readme}: relative link ${href} breaks on npmjs.com; use ${BLOB_BASE}${stripRef(href)} or ${RAW_BASE}${stripRef(href)}`)
    }
    summary.links = parsed.links.length
    summaries[readme] = summary
  }

  return {
    errors,
    warnings,
    summaries,
    externalImages: [...externalImages],
    repoAssetUrls: [...repoAssetUrls],
    badgeTitles,
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function fetchExternalImage(url, { attempts = 3, timeoutMs = 20000 } = {}) {
  let lastError
  const cleanUrl = stripRef(url).toLowerCase()
  const isSvg = cleanUrl.endsWith('.svg') || url === CI_BADGE_URL
  const isVideo = /\.(?:mp4|webm|mov)$/.test(cleanUrl)
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const headers = {
        'User-Agent': 'dsh-data-studio-readme-check',
        Accept: 'image/svg+xml,image/*;q=0.9,video/*;q=0.8,*/*;q=0.1',
      }
      // Only the first bytes are needed to verify large screenshots/GIFs/MP4s;
      // raw.githubusercontent.com supports Range requests.
      if (!isSvg) headers.Range = 'bytes=0-2047'
      const response = await fetch(url, {
        redirect: 'follow',
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length === 0) throw new Error('empty response body')
      if (isVideo) {
        // raw.githubusercontent.com serves MP4 as application/octet-stream; verify the container magic.
        const isMp4 = bytes.subarray(4, 8).toString('ascii') === 'ftyp'
        const isWebm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3
        if (!contentType.startsWith('video/') && contentType !== 'application/octet-stream') {
          throw new Error(`expected a video content type, got ${contentType || '(none)'}`)
        }
        if (!isMp4 && !isWebm) throw new Error('response is not an MP4 or WebM stream')
      } else if (!contentType.startsWith('image/')) {
        throw new Error(`expected an image content type, got ${contentType || '(none)'}`)
      }
      if (isSvg) {
        const text = bytes.toString('utf8')
        if (!/<svg[\s>]/i.test(text) || !/<title>[\s\S]*?<\/title>/i.test(text)) {
          throw new Error('SVG response is incomplete or has no <title>')
        }
      }
      return { status: response.status, contentType, bytes: bytes.length, finalUrl: response.url }
    } catch (error) {
      lastError = error
      if (attempt + 1 < attempts) await sleep(800 * (attempt + 1))
    }
  }
  throw new Error(lastError?.message || String(lastError))
}

export async function checkExternalImages(urls = [], { log = console.log } = {}) {
  const errors = []
  for (const url of urls) {
    try {
      const result = await fetchExternalImage(url)
      log(`  ok    ${url}  (HTTP ${result.status}, ${result.contentType}, ${result.bytes} bytes)`)
    } catch (error) {
      errors.push(`${url}: ${error.message}`)
      log(`  FAIL  ${url}  ${error.message}`)
    }
  }
  return errors
}

export async function checkGitHubRendering({ root = ROOT, token = process.env.GITHUB_TOKEN || '', log = console.log } = {}) {
  const errors = []
  const headers = {
    'User-Agent': 'dsh-data-studio-readme-check',
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
  }
  if (token) headers.Authorization = `Bearer ${token}`
  const expectedBadges = EXPECTED_BADGE_FILES.map((name) => `${RAW_BASE}${BADGE_DIR}/${name}`)
  for (const readme of README_FILES) {
    const markdown = await readFile(path.join(root, readme), 'utf8')
    let html
    try {
      const response = await fetch('https://api.github.com/markdown', {
        method: 'POST',
        headers,
        body: JSON.stringify({ text: markdown, mode: 'gfm', context: REPO_SLUG }),
        signal: AbortSignal.timeout(30000),
      })
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 240)}`)
      }
      html = await response.text()
    } catch (error) {
      errors.push(`${readme}: GitHub Markdown render failed (${error.message})`)
      log(`  FAIL  ${readme}: ${error.message}${token ? '' : ' (set GITHUB_TOKEN to raise the anonymous API limit)'}`)
      continue
    }
    const $ = cheerio.load(html)
    const headings = $('h1').map((_, el) => $(el).text().trim()).get()
    if (headings.length !== 1 || headings[0] !== 'dsh-data-studio') {
      errors.push(`${readme}: GitHub rendered H1 ${JSON.stringify(headings)} instead of ["dsh-data-studio"]`)
    }
    const text = $.root().text()
    if (text.split('\n').some((line) => /^\s*#\s+dsh-data-studio\s*$/.test(line))) {
      errors.push(`${readme}: GitHub rendered a literal "# dsh-data-studio" line`)
    }
    const images = $('img').map((_, el) => ({ src: $(el).attr('src') || '', alt: $(el).attr('alt') || '' })).get()
    const renderedSrcs = new Set(images.map((image) => image.src.trim()))
    for (const badge of expectedBadges) {
      if (!renderedSrcs.has(badge)) errors.push(`${readme}: GitHub render is missing local badge ${badge}`)
    }
    for (const image of images) {
      if (!image.alt) errors.push(`${readme}: GitHub render has an image without alt (${image.src})`)
      if (!isExternalRef(image.src) && !/^data:/i.test(image.src)) {
        errors.push(`${readme}: GitHub render contains a relative image URL ${image.src}; use ${RAW_BASE}<repo path>`)
      }
      if (isExternalRef(image.src) && !rawLocalPath(image.src) && !ALLOWED_EXTERNAL_IMAGES.some((allowed) => image.src === allowed || image.src.startsWith(`${allowed}?`))) {
        errors.push(`${readme}: GitHub render includes non-allowlisted external image ${image.src}`)
      }
    }
    log(`  ok    ${readme}: GitHub GFM rendered H1 + ${images.length} images, ${expectedBadges.length} repo-hosted badges`)
  }
  return errors
}

function formatStars(count) {
  if (count < 1000) return String(count)
  return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k`
}

export async function checkBadgeFreshness({ root = ROOT, token = process.env.GITHUB_TOKEN || '', log = console.log } = {}) {
  const warnings = []
  const headers = { 'User-Agent': 'dsh-data-studio-readme-check', Accept: 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  try {
    const npmBadge = svgTitle(await readFile(path.join(root, BADGE_DIR, 'npm.svg'), 'utf8'))
    const response = await fetch('https://registry.npmjs.org/dsh-data-studio/latest', { headers, signal: AbortSignal.timeout(20000) })
    if (!response.ok) throw new Error(`npm registry HTTP ${response.status}`)
    const latest = (await response.json()).version
    const expected = `npm: v${latest}`
    if (npmBadge !== expected) {
      warnings.push(`${BADGE_DIR}/npm.svg shows "${npmBadge}" but npm latest is "${expected}"; run "npm run badges"`)
      log(`  warn  npm badge: ${npmBadge} (latest published: ${expected})`)
    } else {
      log(`  ok    npm badge: ${npmBadge}`)
    }
  } catch (error) {
    warnings.push(`could not verify npm badge freshness: ${error.message}`)
    log(`  warn  npm badge freshness: ${error.message}`)
  }
  try {
    const starsBadge = svgTitle(await readFile(path.join(root, BADGE_DIR, 'stars.svg'), 'utf8'))
    const response = await fetch(`https://api.github.com/repos/${REPO_SLUG}`, { headers, signal: AbortSignal.timeout(20000) })
    if (!response.ok) throw new Error(`GitHub API HTTP ${response.status}`)
    const data = await response.json()
    const expected = `stars: ${formatStars(Number(data.stargazers_count) || 0)}`
    if (starsBadge !== expected) {
      warnings.push(`${BADGE_DIR}/stars.svg shows "${starsBadge}" but GitHub reports "${expected}"; run "npm run badges"`)
      log(`  warn  stars badge: ${starsBadge} (GitHub: ${expected})`)
    } else {
      log(`  ok    stars badge: ${starsBadge}`)
    }
  } catch (error) {
    warnings.push(`could not verify stars badge freshness: ${error.message}`)
    log(`  warn  stars badge freshness: ${error.message}`)
  }
  return warnings
}

async function main() {
  const args = new Set(process.argv.slice(2))
  const offline = args.has('--offline')
  const json = args.has('--json')
  const out = (line = '') => {
    if (!json) console.log(line)
  }
  out('README asset audit')
  out('===================')
  const local = await validateReadmes()
  for (const [readme, summary] of Object.entries(local.summaries)) {
    out(`  ${readme}: ${summary.images} images (${summary.localImages} repo-hosted via raw GitHub, ${summary.externalImages} external), ${summary.badges} repo-hosted badges, ${summary.mediaLinks} media links, ${summary.links} links`)
  }
  for (const warning of local.warnings) out(`  warn  ${warning}`)
  for (const error of local.errors) out(`  FAIL  ${error}`)
  const errors = [...local.errors]
  const warnings = [...local.warnings]
  if (!local.errors.length) out('  ok    repo images, SVG badges, absolute raw/blob URLs, headings and media links are valid')

  let externalErrors = []
  let renderErrors = []
  if (!offline) {
    out('\nExternal images & repo media URLs (network)')
    out('------------------------------------------')
    const networkUrls = [...new Set([...local.repoAssetUrls, ...local.externalImages])]
    externalErrors = await checkExternalImages(networkUrls, { log: out })
    errors.push(...externalErrors)

    out('\nGitHub Markdown API rendering (GFM)')
    out('------------------------------------')
    renderErrors = await checkGitHubRendering({ log: out })
    errors.push(...renderErrors)

    out('\nBadge freshness (advisory)')
    out('---------------------------')
    const freshnessWarnings = await checkBadgeFreshness({ log: out })
    warnings.push(...freshnessWarnings)
  }

  if (json) {
    console.log(JSON.stringify({ offline, summaries: local.summaries, warnings, errors }, null, 2))
  } else {
    out('')
    if (warnings.length) out(`${warnings.length} warning(s); ${errors.length} error(s).`)
    else out(errors.length ? `${errors.length} error(s).` : 'README asset audit passed.')
    if (offline) out('(offline mode: external image and GitHub rendering checks were skipped)')
  }
  return errors.length ? 1 : 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
