import assert from 'node:assert/strict'
import test from 'node:test'
import { copyMessage, forwardMessage, readLike, saveLike } from '../src/messageActions.js'
import { findLinks } from '../src/mentions.js'

function documentMock(result = true) {
  const field = { value: '', style: {}, setAttribute() {}, select() { this.selected = true }, remove() { this.removed = true } }
  return { field, body: { append(value) { this.value = value } }, activeElement: { focus() {} }, createElement() { return field }, execCommand() { return result } }
}

test('copy uses clipboard and falls back when permission is denied', async () => {
  let copied = ''
  assert.equal(await copyMessage('Привет', { clipboard: { async writeText(text) { copied = text } } }, {}), true)
  assert.equal(copied, 'Привет')
  const document = documentMock()
  assert.equal(await copyMessage('Текст', { clipboard: { async writeText() { throw new Error('denied') } } }, document), true)
  assert.equal(document.field.value, 'Текст')
  assert.equal(document.field.removed, true)
})

test('likes are restored by message id and can be removed', () => {
  const values = new Map(); const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) }
  assert.equal(readLike('answer', storage), false)
  saveLike('answer', true, storage); assert.equal(readLike('answer', storage), true)
  saveLike('answer', false, storage); assert.equal(readLike('answer', storage), false)
  assert.equal(readLike('other', storage), false)
})

test('source links preserve balanced parentheses and strip surrounding punctuation', () => {
  assert.deepEqual(findLinks('Смотри (https://example.org/item_(one)).').map((item) => item.url), ['https://example.org/item_(one)'])
  assert.deepEqual(findLinks('https://example.org/one, https://example.org/two!').map((item) => item.url), ['https://example.org/one', 'https://example.org/two'])
})

test('forward uses native share when available and reports clipboard fallback', async () => {
  let shared
  assert.equal(await forwardMessage('Ответ', { async share(value) { shared = value } }, {}), 'shared')
  assert.deepEqual(shared, { text: 'Ответ' })
  assert.equal(await forwardMessage('Ответ', { async share() { throw Object.assign(new Error(), { name: 'AbortError' }) } }, {}), 'cancelled')
  assert.equal(await forwardMessage('Ответ', {}, documentMock()), 'copied')
  assert.equal(await forwardMessage('Ответ', {}, documentMock(false)), 'failed')
})
