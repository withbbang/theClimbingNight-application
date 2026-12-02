/** 마지막 글자에 받침이 있으면 '을', 없으면 '를'. 한글이 아니면 둘 다 적는다. */
export function objectParticle(word: string) {
  if (word === '') {
    return '을(를)';
  }
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) {
    return '을(를)';
  }
  return code % 28 === 0 ? '를' : '을';
}
