import { objectParticle } from '@/lib/korean';

describe('objectParticle', () => {
  it('uses 을 after a final consonant', () => {
    expect(objectParticle('슬랩요정')).toBe('을');
    expect(objectParticle('볼더왕')).toBe('을');
  });

  it('uses 를 after a vowel ending', () => {
    expect(objectParticle('크림프장이')).toBe('를');
    expect(objectParticle('홀드지기')).toBe('를');
  });

  it('writes both when the last character is not Hangul', () => {
    expect(objectParticle('Alex')).toBe('을(를)');
    expect(objectParticle('회원1')).toBe('을(를)');
  });
});

describe('objectParticle with an empty word', () => {
  it('writes both', () => {
    expect(objectParticle('')).toBe('을(를)');
  });
});
