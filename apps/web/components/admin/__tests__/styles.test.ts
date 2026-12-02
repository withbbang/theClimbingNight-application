import { adminDangerButtonClass } from '@/components/admin/styles';

it('puts the on-danger text color on the danger button', () => {
  // 레일 안에서는 위험색이 밝아져 흰 글자가 AA를 넘지 못한다. 글자색도 함께 바뀌는 변수를 쓴다.
  expect(adminDangerButtonClass).toContain('bg-danger');
  expect(adminDangerButtonClass).toContain('text-on-danger');
  expect(adminDangerButtonClass).not.toContain('text-surface');
});
