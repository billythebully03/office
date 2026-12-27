import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { AGENTS, BILL, CALL_DURATION_MS, CALL_EXIT_MS, CALL_FADE_MS, CALL_SHIMMER_MS, CALL_SWITCH_MS, SEARCH_DURATION_MS, THINKING_DURATION_MS, TOOL_DEFINITIONS, TOOL_FADE_MS, activeActivity, activityOpacity, callingOpacity, callingShimmer, chooseCall, createMockActivities, createToolActivity } from '../src/agents.js'

const files = new Set(['bill.png', 'todd.png', 'josy.png', 'patrick.png', 'ralph.png'])

test('Bill calls a random verb and a random available agent', () => {
  assert.equal(BILL.image, '/bill.png')
  for (const agent of AGENTS) {
    assert.ok(files.has(agent.image.slice(1)))
    assert.equal(readFileSync(new URL(`../public/${agent.image.slice(1)}`, import.meta.url)).subarray(1, 4).toString(), 'PNG')
  }
  assert.deepEqual(chooseCall(() => 0), { agent: AGENTS[0], text: 'Зову Тода' })
  assert.equal(chooseCall(() => 0.5).text, 'Бужу Джози')
  assert.equal(chooseCall(() => 0.99).text, 'Вызываю Ральфа')
  assert.equal(chooseCall((() => { const values = [0.9, 0.3]; return () => values.shift() })()).text, 'Вызываю Патрика')
})

test('the calling status fades in and out over two to three seconds', () => {
  assert.equal(callingOpacity(-1), 0)
  assert.equal(callingOpacity(0), 0)
  assert.ok(callingOpacity(CALL_FADE_MS / 2) > 0 && callingOpacity(CALL_FADE_MS / 2) < 1)
  assert.equal(callingOpacity(CALL_FADE_MS), 1)
  assert.equal(callingOpacity(CALL_EXIT_MS), 1)
  assert.ok(callingOpacity(CALL_EXIT_MS + 100) < 1)
  assert.equal(callingOpacity(CALL_DURATION_MS), 0)
  assert.equal(CALL_SWITCH_MS, CALL_DURATION_MS)
  assert.equal(callingOpacity(100, true), 1)
})

test('the status shimmer moves left to right about once every two seconds', () => {
  assert.equal(callingShimmer(0), 0)
  assert.equal(callingShimmer(CALL_SHIMMER_MS / 2), 0.5)
  assert.equal(callingShimmer(CALL_SHIMMER_MS), 0)
})

test('mock tools use the supplied icon and Russian status phrases', () => {
  assert.deepEqual(TOOL_DEFINITIONS.search.texts, ['Ищу в интернете...', 'Копаюсь в сети...'])
  assert.deepEqual(TOOL_DEFINITIONS.thinking.texts, ['Думаю...', 'Размышляю о смысле бытия...', 'Философствую...'])
  assert.deepEqual(createToolActivity('search', 100, () => 0), { kind: 'search', image: '/net.png', text: 'Ищу в интернете...', startedAt: 100, duration: SEARCH_DURATION_MS, fade: TOOL_FADE_MS })
  assert.equal(createToolActivity('search', 100, () => 0.99).text, 'Копаюсь в сети...')
  assert.equal(createToolActivity('thinking', 100, () => 0).image, '/guess.png')
  assert.equal(createToolActivity('thinking', 100, () => 0.5).text, 'Размышляю о смысле бытия...')
  assert.equal(createToolActivity('thinking', 100, () => 0.99).text, 'Философствую...')
  assert.equal(createToolActivity('unknown', 100), null)
})

test('search and thinking follow the call in order and do not overlap', () => {
  const start = 1000
  const message = { calling: { text: 'Зову Тода', startedAt: start }, activities: createMockActivities(start + CALL_DURATION_MS, () => 0) }
  const search = message.activities[0]
  const thinking = message.activities[1]
  assert.equal(search.startedAt, start + CALL_DURATION_MS)
  assert.equal(thinking.startedAt, search.startedAt + search.duration)
  assert.equal(activeActivity(message, start - 1), null)
  assert.equal(activeActivity(message, start).kind, 'calling')
  assert.equal(activeActivity(message, start + CALL_DURATION_MS - 1).kind, 'calling')
  assert.equal(activeActivity(message, search.startedAt).kind, 'search')
  assert.equal(activeActivity(message, thinking.startedAt - 1).kind, 'search')
  assert.equal(activeActivity(message, thinking.startedAt).kind, 'thinking')
  assert.equal(activeActivity(message, thinking.startedAt + thinking.duration - 1).kind, 'thinking')
  assert.equal(activeActivity(message, thinking.startedAt + thinking.duration), null)
  assert.equal(activeActivity({ activities: [createToolActivity('thinking', 0, () => 0)] }, 1).kind, 'thinking')
})

test('the composer and activity PNG assets are present', () => {
  for (const name of ['tools.png', 'net.png', 'guess.png', 'snow.png', 'send.png', 'like.png', 'copy.png', 'share.png']) {
    const png = readFileSync(new URL(`../public/${name}`, import.meta.url))
    assert.equal(png.subarray(1, 4).toString(), 'PNG')
    assert.ok(png.readUInt32BE(16) > 0)
    assert.ok(png.readUInt32BE(20) > 0)
  }
})

test('tool status fades in and out and respects reduced motion', () => {
  assert.equal(activityOpacity(-1, SEARCH_DURATION_MS), 0)
  assert.equal(activityOpacity(0, SEARCH_DURATION_MS), 0)
  assert.ok(activityOpacity(TOOL_FADE_MS / 2, SEARCH_DURATION_MS) > 0)
  assert.equal(activityOpacity(TOOL_FADE_MS, SEARCH_DURATION_MS), 1)
  assert.equal(activityOpacity(SEARCH_DURATION_MS - TOOL_FADE_MS, SEARCH_DURATION_MS), 1)
  assert.ok(activityOpacity(SEARCH_DURATION_MS - TOOL_FADE_MS / 2, SEARCH_DURATION_MS) < 1)
  assert.equal(activityOpacity(SEARCH_DURATION_MS, SEARCH_DURATION_MS), 0)
  assert.equal(activityOpacity(1, SEARCH_DURATION_MS, TOOL_FADE_MS, true), 1)
  assert.equal(activityOpacity(SEARCH_DURATION_MS, SEARCH_DURATION_MS, TOOL_FADE_MS, true), 0)
})
