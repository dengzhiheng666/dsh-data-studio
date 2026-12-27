// Offline regression checks for README.md / README-zh-CN.md assets, local badges,
// headings and links.  Network checks (external images, GitHub GFM rendering,
// badge freshness) live in scripts/check-readme.mjs and run in CI.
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
  README_FILES,
  ROOT,
  collectReadme,
  inspectAssetFile,
  renderReadme,
  stripRef,
  validateReadmes,
} from '../scripts/check-readme.mjs'
import { badgeDefinitions, svgTitle, assertSafeBadgeSvg } from '../scripts/sync-badges.mjs'

const PKG = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'))
const EXPECTED_BADGES = EXPECTED_BADGE_FILES.map((name) => `${BADGE_DIR}/${name}`)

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
})

test('every README image is a valid local file or the allowlisted CI badge', async () => {
  for (const name of README_FILES) {
    const parsed = collectReadme(await readReadme(name))
    assert.ok(parsed.images.length > 0)
    for (const image of parsed.images) {
      assert.ok(image.alt, `${name}: ${image.src} needs alt text`)
      assert.ok(!/shields\.io|badgen\.net|badge\.fury\.io|nodei\.co/i.test(image.src), `${name}: third-party badge URL is back: ${image.src}`)
      if (/^https?:\/\//i.test(image.src)) {
        assert.ok(ALLOWED_EXTERNAL_IMAGES.includes(image.src), `${name}: external image must be allowlisted: ${image.src}`)
      } else {
        const local = stripRef(image.src)
        assert.ok(!local.startsWith('/') && !local.includes('..'), `${name}: image path must stay repo-relative: ${image.src}`)
        const result = await inspectAssetFile(path.join(ROOT, local), IMAGE_EXTS)
        assert.ok(result.ok, `${name}: local image ${image.src} is broken (${result.reason})`)
      }
    }
  }
})

test('both READMEs use the checked-in local SVG badge bar in the expected order', async () => {
  for (const name of README_FILES) {
    const parsed = collectReadme(await readReadme(name))
    const localBadges = [...new Set(parsed.images.map((image) => image.src).filter((src) => src.startsWith(`${BADGE_DIR}/`)))]
    assert.deepEqual(localBadges, EXPECTED_BADGES, `${name}: badge bar must reference the local SVGs in order`)
  }
})

test('local SVG badges are valid, safe and carry the expected labels', async () => {
  const definitions = badgeDefinitions(PKG)
  assert.deepEqual(definitions.map((def) => `${BADGE_DIR}/${def.file}`), EXPECTED_BADGES)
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

test('README local media links resolve to valid image/video assets', async () => {
  for (const name of README_FILES) {
    const parsed = collectReadme(await readReadme(name))
    assert.ok(parsed.mediaLinks.length >= 15, `${name}: expected full-resolution links for screenshots and demo media`)
    for (const link of parsed.mediaLinks) {
      assert.ok(!/^https?:\/\//i.test(link.href), `${name}: media link should be local: ${link.href}`)
      const local = stripRef(link.href)
      assert.ok(!local.startsWith('/') && !local.includes('..'), `${name}: media link must stay repo-relative: ${link.href}`)
      const result = await inspectAssetFile(path.join(ROOT, local))
      assert.ok(result.ok, `${name}: linked media ${link.href} is broken (${result.reason})`)
    }
  }
  const zh = await readReadme('README-zh-CN.md')
  const en = await readReadme('README.md')
  for (const required of ['docs/assets/readme/hero.zh.jpg', 'docs/assets/readme/demo.zh.mp4', 'docs/assets/readme/export.zh.jpg']) {
    assert.ok(zh.includes(required), `README-zh-CN.md should link ${required}`)
  }
  for (const required of ['docs/assets/readme/hero.en.jpg', 'docs/assets/readme/demo.en.mp4', 'docs/assets/readme/dashboard.en.jpg']) {
    assert.ok(en.includes(required), `README.md should link ${required}`)
  }
})

test('CI status badge points at this repository workflow', async () => {
  for (const name of README_FILES) {
    const parsed = collectReadme(await readReadme(name))
    const ciImages = parsed.images.filter((image) => image.src === CI_BADGE_URL)
    assert.equal(ciImages.length, 1, `${name}: expected one GitHub Actions CI badge`)
    assert.ok(parsed.links.some((link) => link.href === CI_WORKFLOW_URL), `${name}: CI badge should link to the workflow`)
    assert.deepEqual(ALLOWED_EXTERNAL_IMAGES, [CI_BADGE_URL])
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
