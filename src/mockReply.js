const INTRO = 'Это **демо-ответ**.'
const OUTRO = 'Модели пока нет, но текст появляется так же, как появится настоящий ответ: кусками, //плавно и быстро//.'
const TABLE = [
  '| Возможность | Состояние |',
  '| :--- | ---: |',
  '| **Форматирование** | Готово |',
  '| //Таблицы// | В примере |',
  '| Ответы | По очереди |',
].join('\n')

const FILE = '[file:plan-27-december]'

export function mockReplyFor(messageNumber = 1) {
  if (messageNumber !== 1 && messageNumber % 2 !== 0) return `${INTRO} ${OUTRO}`
  const blocks = [INTRO, FILE]
  if (messageNumber % 2 === 0) blocks.push(TABLE)
  blocks.push(OUTRO)
  return blocks.join('\n\n')
}
