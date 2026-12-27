// Offline regression checks for README.md / README-zh-CN.md assets, local badges,
// headings and links.  README media and badges must use absolute raw.githubusercontent.com
// URLs so they render on both GitHub and npmjs.com (npm does not resolve relative paths).
// Network checks (every raw asset URL, the CI badge, GitHub GFM rendering, badge freshness)
// live in scripts/check-readme.mjs and run in CI.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import {
  ALLOWED_EXTERNAL_IMAGES,
  BADGE_DIR,
  CI_BADGE_URL,
  CI_WORKFLOW_URL,
  EXPECTED_BADGE_FILES,
  IMAGE_EXTS,
  RAW_BASE,
  README_FILES,
  ROOT,
  blobLocalPath,
  collectReadme,
  inspectAssetFile,
  inspectPlainFile,
  rawLocalPath,
  renderReadme,
  validateReadmes,
} from '../scripts/check-readme.mjs'
import { badgeDefinitions, svgTitle, assertSafeBadgeSvg } from '../scripts/sync-badges.mjs'

const PKG = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'))
const EXPECTED_BADGES = EXPECTED_BADGE_FILES.map((name) => `${RAW_BASE}${BADGE_DIR}/${name}`)

async function readReadme(name) {
  return readFile(path.join(ROOT, name), 'utf8')
}

test('offline README audit passes for both languages', async () => {
  const result = await validateReadmes()
  assert.deepEqual(result.errors, [])
  assert.deepEqual(Object.keys(result.summaries).sort(), [...README_FILES].sort())
  for (const name of README_FILES) {
    const summary = result.summaries[name]
    assert.ok(summary.images >= 20, `${name} should contain screenshots + badges, got ${summary.images} images`)
    assert.equal(summary.badges, 6)
    assert.ok(summary.mediaLinks >= 15, `${name} should link full-resolution media, got ${summary.mediaLinks}`)
  }
  assert.deepEqual(result.externalImages, ALLOWED_EXTERNAL_IMAGES)
  assert.ok(result.repoAssetUrls.every((url) => rawLocalPath(url)), 'repo asset URLs must map to files in this repository')
  assert.ok(result.repoAssetUrls.length >= 30, 'all raw badges/screenshots/demo media should be covered by the online audit')
})

test('every README image is the allowlisted CI badge or a raw GitHub URL backed by a valid local file', async () => {
  for (const name of README_FILES) {
    const parsed = collectReadme(await readReadme(name))
    assert.ok(parsed.images.length > 0)
    for (const image of parsed.images) {
      assert.ok(image.alt, `${name}: ${image.src} needs alt text`)
      assert.ok(!/shields\.io|badgen\.net|badge\.fury\.io|nodei\.co/i.test(image.src), `${name}: third-party badge URL is back: ${image.src}`)
      if (image.src === CI_BADGE_URL) continue
      const local = rawLocalPath(image.src)
      assert.ok(local, `${name}: image must use an absolute ${RAW_BASE} URL (npmjs.com does not resolve relative paths): ${image.src}`)
      const result = await inspectAssetFile(path.join(ROOT, local), IMAGE_EXTS)
      assert.ok(result.ok, `${name}: repo image ${image.src} is broken (${result.reason})`)
    }
  }
})

test('both READMEs use the repo-hosted SVG badge bar in the expected order', async () => {
  for (const name of README_FILES) {
    const parsed = collectReadme(await readReadme(name))
    const badgeUrls = [...new Set(parsed.images.map((image) => image.src).filter((src) => rawLocalPath(src)?.startsWith(`${BADGE_DIR}/`)))]
    assert.deepEqual(badgeUrls, EXPECTED_BADGES, `${name}: badge bar must reference the repo-hosted SVGs in order`)
    assert.ok(badgeUrls.every((url) => url.startsWith(`${RAW_BASE}${BADGE_DIR}/`)))
  }
})

test('local SVG badges are valid, safe and carry the expected labels', async () => {
  const definitions = badgeDefinitions(PKG)
  assert.deepEqual(definitions.map((def) => `${BADGE_DIR}/${def.file}`), EXPECTED_BADGE_FILES.map((name) => `${BADGE_DIR}/${name}`))
  const files = (await readdir(path.join(ROOT, BADGE_DIR))).filter((name) => name.endsWith('.svg')).sort()
  assert.deepEqual(files, [...EXPECTED_BADGE_FILES].sort(), 'no orphan or missing badge SVGs in docs/assets/badges')
  for (const def of definitions) {
    const svg = await readFile(path.join(ROOT, BADGE_DIR, def.file), 'utf8')
    assertSafeBadgeSvg(svg, def.file)
    const title = svgTitle(svg)
    if (def.title) assert.equal(title, def.title, def.file)
    else assert.match(title, def.titlePattern, def.file)
    assert.match(svg, /<title>[\s\S]*?<\/title>/, `${def.file} must expose a <title>`)
  }
  assert.match(svgTitle(await readFile(path.join(ROOT, BADGE_DIR, 'npm.svg'), 'utf8')), /^npm: v\d+\.\d+\.\d+/)
  assert.match(svgTitle(await readFile(path.join(ROOT, BADGE_DIR, 'stars.svg'), 'utf8')), /^stars: [\d.,]+k?$/i)
})

test('READMEs render exactly one real H1 and no literal hash heading', async () => {
  for (const name of README_FILES) {
    const markdown = await readReadme(name)
    const parsed = collectReadme(markdown)
    assert.deepEqual(parsed.headings, ['dsh-data-studio'], `${name}: H1 regression`)
    assert.deepEqual(parsed.literalHashLines, [], `${name}: "# dsh-data-studio" leaked into rendered text`)
    assert.match(renderReadme(markdown), /<h1[^>]*>\s*dsh-data-studio\s*<\/h1>/)
    assert.ok(!parsed.renderedText.includes('</a>\n# dsh-data-studio'), `${name}: heading must be separated from the hero HTML block`)
  }
})

test('README media links and file links resolve on npmjs.com and GitHub', async () => {
  for (const name of README_FILES) {
    const parsed = collectReadme(await readReadme(name))
    assert.ok(parsed.mediaLinks.length >= 15, `${name}: expected full-resolution links for screenshots and demo media`)
    for (const link of parsed.mediaLinks) {
      const local = rawLocalPath(link.href) || blobLocalPath(link.href)
      assert.ok(local, `${name}: media link must be an absolute raw/blob GitHub URL: ${link.href}`)
      const result = await inspectAssetFile(path.join(ROOT, local))
      assert.ok(result.ok, `${name}: linked media ${link.href} is broken (${result.reason})`)
    }
    for (const link of parsed.links) {
      if (!link.href) continue // named anchors such as <a id="quality"></a> have no href
      assert.match(link.href, /^(https?:\/\/|#|mailto:|tel:)/i, `${name}: relative link breaks on npmjs.com: ${link.href}`)
      if (link.href.startsWith('https://github.com/dengzhiheng666/dsh-data-studio/blob/main/')) {
        const local = blobLocalPath(link.href)
        assert.ok(local, `${name}: unexpected blob link ${link.href}`)
        const result = await inspectPlainFile(path.join(ROOT, local))
        assert.ok(result.ok, `${name}: blob link ${link.href} points to a missing file (${result.reason})`)
      }
    }
  }
  const zh = await readReadme('README-zh-CN.md')
  const en = await readReadme('README.md')
  for (const required of ['docs/assets/readme/hero.zh.jpg', 'docs/assets/readme/demo.zh.mp4', 'docs/assets/readme/export.zh.jpg']) {
    assert.ok(zh.includes(`${RAW_BASE}${required}`), `README-zh-CN.md should link ${RAW_BASE}${required}`)
  }
  for (const required of ['docs/assets/readme/hero.en.jpg', 'docs/assets/readme/demo.en.mp4', 'docs/assets/readme/dashboard.en.jpg']) {
    assert.ok(en.includes(`${RAW_BASE}${required}`), `README.md should link ${RAW_BASE}${required}`)
  }
})

test('CI status badge points at this repository workflow', async () => {
  for (const name of README_FILES) {
    const parsed = collectReadme(await readReadme(name))
    const ciImages = parsed.images.filter((image) => image.src === CI_BADGE_URL)
    assert.equal(ciImages.length, 1, `${name}: expected one GitHub Actions CI badge`)
    assert.ok(parsed.links.some((link) => link.href === CI_WORKFLOW_URL), `${name}: CI badge should link to the workflow`)
    assert.deepEqual(ALLOWED_EXTERNAL_IMAGES, [CI_BADGE_URL])
    assert.equal(parsed.images.filter((image) => !rawLocalPath(image.src) && image.src !== CI_BADGE_URL).length, 0)
  }
})

test('tests badge count matches both READMEs claims', async () => {
  const title = svgTitle(await readFile(path.join(ROOT, BADGE_DIR, 'tests.svg'), 'utf8'))
  const match = /^tests: (\d+) passing$/.exec(title)
  assert.ok(match, `unexpected tests badge title: ${title}`)
  const count = Number(match[1])
  assert.ok(Number.isInteger(count) && count >= 202)
  const en = await readReadme('README.md')
  const zh = await readReadme('README-zh-CN.md')
  for (const needle of [`${count} automated tests`, `${count} / ${count}`, `${count} tests passing`]) {
    assert.ok(en.includes(needle), `README.md should mention "${needle}"`)
  }
  for (const needle of [`${count} 项自动化测试`, `${count} / ${count}`, `${count} 项测试通过`]) {
    assert.ok(zh.includes(needle), `README-zh-CN.md should mention "${needle}"`)
  }
})
