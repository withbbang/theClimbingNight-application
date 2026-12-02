import { useState } from 'react';

import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ReasonDialog } from '@/components/admin/ReasonDialog';
import { renderWithMotion } from '@/test-utils/motion';

function Harness({ onCancel = vi.fn() }: { onCancel?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        열기
      </button>
      <ReasonDialog
        open={open}
        title="기록을 취소할까요?"
        description="사유가 본인에게 보여요."
        reasonLabel="취소 사유"
        confirmLabel="확정"
        onConfirm={vi.fn()}
        onCancel={() => {
          onCancel();
          setOpen(false);
        }}
      />
    </>
  );
}

async function openDialog(onCancel: () => void) {
  const user = userEvent.setup();
  renderWithMotion(<Harness onCancel={onCancel} />);
  await user.click(screen.getByRole('button', { name: '열기' }));
  return screen.getByRole('textbox', { name: '취소 사유' });
}

it('ignores Escape while a Hangul composition is in progress', async () => {
  // given
  const onCancel = vi.fn();
  const input = await openDialog(onCancel);

  // when
  fireEvent.keyDown(input, { key: 'Escape', isComposing: true });

  // then
  expect(onCancel).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('closes on a plain Escape', async () => {
  // given
  const onCancel = vi.fn();
  const input = await openDialog(onCancel);

  // when
  fireEvent.keyDown(input, { key: 'Escape' });

  // then
  expect(onCancel).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
