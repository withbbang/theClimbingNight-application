import { useState } from 'react';

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BulkBar } from '@/components/admin/BulkBar';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { renderWithMotion } from '@/test-utils/motion';

function Harness({
  pending = false,
  onConfirm = vi.fn(),
}: {
  pending?: boolean;
  onConfirm?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        강등
      </button>
      <ConfirmDialog
        open={open}
        title="크림프장인을 동호회원으로 내릴까요?"
        description="운영진 메뉴가 앱에서 사라져요."
        confirmLabel="강등"
        tone="danger"
        pending={pending}
        onConfirm={onConfirm}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}

it('focuses cancel when opened', async () => {
  // given
  const user = userEvent.setup();
  renderWithMotion(<Harness />);

  // when
  await user.click(screen.getByRole('button', { name: '강등' }));

  // then
  const dialog = screen.getByRole('dialog', { name: '크림프장인을 동호회원으로 내릴까요?' });
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(dialog).toHaveAccessibleDescription('운영진 메뉴가 앱에서 사라져요.');
  expect(screen.getByRole('button', { name: '취소' })).toHaveFocus();
});

it('closes on Escape', async () => {
  // given
  const user = userEvent.setup();
  renderWithMotion(<Harness />);
  await user.click(screen.getByRole('button', { name: '강등' }));

  // when
  await user.keyboard('{Escape}');

  // then
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('calls onConfirm', async () => {
  // given
  const user = userEvent.setup();
  const onConfirm = vi.fn();
  renderWithMotion(<Harness onConfirm={onConfirm} />);
  await user.click(screen.getByRole('button', { name: '강등' }));

  // when
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '강등' }));

  // then
  expect(onConfirm).toHaveBeenCalledTimes(1);
});

it('disables confirm while pending', async () => {
  // given
  const user = userEvent.setup();
  const onConfirm = vi.fn();
  renderWithMotion(<Harness pending onConfirm={onConfirm} />);

  // when
  await user.click(screen.getByRole('button', { name: '강등' }));

  // then
  const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: '강등' });
  expect(confirm).toHaveAttribute('aria-disabled', 'true');
  await user.click(confirm);
  expect(onConfirm).not.toHaveBeenCalled();
});

function PendingHarness() {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        강등
      </button>
      <ConfirmDialog
        open={open}
        title="크림프장인을 동호회원으로 내릴까요?"
        description="운영진 메뉴가 앱에서 사라져요."
        confirmLabel="강등"
        pending={pending}
        onConfirm={() => setPending(true)}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}

it('keeps focus inside and closes on Escape after confirm turns pending', async () => {
  // given
  const user = userEvent.setup();
  renderWithMotion(<PendingHarness />);
  await user.click(screen.getByRole('button', { name: '강등' }));
  const dialog = screen.getByRole('dialog');

  // when
  await user.click(within(dialog).getByRole('button', { name: '강등' }));

  // then
  expect(within(dialog).getByRole('button', { name: '강등' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  expect(dialog).toContainElement(document.activeElement as HTMLElement);

  await user.tab();
  expect(dialog).toContainElement(document.activeElement as HTMLElement);

  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('returns focus to the opener after closing', async () => {
  // given
  const user = userEvent.setup();
  renderWithMotion(<Harness />);
  const opener = screen.getByRole('button', { name: '강등' });
  await user.click(opener);

  // when
  await user.click(screen.getByRole('button', { name: '취소' }));

  // then
  expect(opener).toHaveFocus();
});

function RemovingHarness() {
  const [open, setOpen] = useState(false);
  const [showOpener, setShowOpener] = useState(true);
  return (
    <>
      <h1>회원 목록</h1>
      {showOpener && (
        <button type="button" onClick={() => setOpen(true)}>
          강등
        </button>
      )}
      <ConfirmDialog
        open={open}
        title="크림프장인을 동호회원으로 내릴까요?"
        description="운영진 메뉴가 앱에서 사라져요."
        confirmLabel="강등"
        onConfirm={() => {
          setShowOpener(false);
          setOpen(false);
        }}
        onCancel={() => setOpen(false)}
        returnFocus={() => document.querySelector('h1')}
      />
    </>
  );
}

it('focuses returnFocus when the opener is gone', async () => {
  // given
  const user = userEvent.setup();
  renderWithMotion(<RemovingHarness />);
  await user.click(screen.getByRole('button', { name: '강등' }));

  // when
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '강등' }));

  // then
  const heading = screen.getByRole('heading', { name: '회원 목록' });
  await waitFor(() => expect(heading).toHaveFocus());
  expect(heading).toHaveAttribute('tabindex', '-1');
});

it('ignores backdrop clicks while pending', async () => {
  // given
  const user = userEvent.setup();
  renderWithMotion(<Harness pending />);
  await user.click(screen.getByRole('button', { name: '강등' }));
  const dialog = screen.getByRole('dialog');

  // when
  await user.click(dialog.previousElementSibling as HTMLElement);

  // then
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('closes on a backdrop click when not pending', async () => {
  // given
  const user = userEvent.setup();
  renderWithMotion(<Harness />);
  await user.click(screen.getByRole('button', { name: '강등' }));

  // when
  await user.click(screen.getByRole('dialog').previousElementSibling as HTMLElement);

  // then
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('wraps Tab from the last button to the first', async () => {
  // given
  const user = userEvent.setup();
  renderWithMotion(<Harness />);
  await user.click(screen.getByRole('button', { name: '강등' }));
  const dialog = screen.getByRole('dialog');
  const cancel = within(dialog).getByRole('button', { name: '취소' });
  const confirm = within(dialog).getByRole('button', { name: '강등' });

  // when
  await user.tab();
  expect(confirm).toHaveFocus();
  await user.tab();

  // then
  expect(cancel).toHaveFocus();

  await user.tab({ shift: true });
  expect(confirm).toHaveFocus();
});

function BulkHarness() {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(2);
  return (
    <>
      <h1>회원 목록</h1>
      <BulkBar count={count}>
        <button type="button" onClick={() => setOpen(true)}>
          자격 해제
        </button>
      </BulkBar>
      <ConfirmDialog
        open={open}
        title="2명의 자격을 해제할까요?"
        description="동호회원 메뉴가 앱에서 사라져요."
        confirmLabel="해제"
        onConfirm={() => {
          setCount(0);
          setOpen(false);
        }}
        onCancel={() => setOpen(false)}
        returnFocus={() => document.querySelector('h1')}
      />
    </>
  );
}

it('skips an opener inside a leaving bulk bar and uses returnFocus', async () => {
  // given
  // 나가는 움직임을 실제로 돌려 막대가 잠시 남아 있게 한다.
  const user = userEvent.setup();
  render(<BulkHarness />);
  await user.click(screen.getByRole('button', { name: '자격 해제' }));

  // when
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '해제' }));

  // then
  expect(screen.getByRole('region', { name: '고른 줄 작업' })).toHaveAttribute('inert');
  await waitFor(() => expect(screen.getByRole('heading', { name: '회원 목록' })).toHaveFocus());
});

function SwitchingHarness() {
  const [open, setOpen] = useState(false);
  const [showOpener, setShowOpener] = useState(true);
  const [target, setTarget] = useState('목록 위');
  return (
    <>
      <h1>목록 위</h1>
      <h2>목록 아래</h2>
      {showOpener && (
        <button type="button" onClick={() => setOpen(true)}>
          강등
        </button>
      )}
      <ConfirmDialog
        open={open}
        title="크림프장인을 동호회원으로 내릴까요?"
        description="운영진 메뉴가 앱에서 사라져요."
        confirmLabel="강등"
        onConfirm={() => {
          setShowOpener(false);
          setTarget('목록 아래');
          setOpen(false);
        }}
        onCancel={() => setOpen(false)}
        returnFocus={() => screen.getByRole('heading', { name: target })}
      />
    </>
  );
}

it('uses the returnFocus passed on the closing render', async () => {
  // given
  const user = userEvent.setup();
  renderWithMotion(<SwitchingHarness />);
  await user.click(screen.getByRole('button', { name: '강등' }));

  // when
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '강등' }));

  // then
  await waitFor(() => expect(screen.getByRole('heading', { name: '목록 아래' })).toHaveFocus());
});
