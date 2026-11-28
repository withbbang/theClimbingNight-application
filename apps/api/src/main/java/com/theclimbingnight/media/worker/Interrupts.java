package com.theclimbingnight.media.worker;

/**
 * 종료 신호(스레드 인터럽트) 판정과, 인터럽트 중에도 꼭 해야 하는 짧은 정리(DB 기록·공개본 삭제)를 돕는다.
 * JDBC·Hikari·AWS SDK는 인터럽트 표시가 켜진 스레드에서 호출을 실패시킬 수 있어, 표시를 잠시 내렸다가 다시 켠다.
 */
final class Interrupts {

	private Interrupts() {
	}

	/** 인터럽트 표시가 켜져 있거나 원인 사슬에 InterruptedException이 있으면 종료 신호로 본다. */
	static boolean isInterrupt(Throwable e) {
		if (Thread.currentThread().isInterrupted()) {
			return true;
		}
		for (Throwable cause = e; cause != null; cause = cause.getCause()) {
			if (cause instanceof InterruptedException) {
				return true;
			}
		}
		return false;
	}

	/** 인터럽트 표시를 내린 채 action을 돌리고, 원래 켜져 있었으면 다시 켠다. */
	static void runUninterrupted(Runnable action) {
		boolean interrupted = Thread.interrupted();
		try {
			action.run();
		} finally {
			if (interrupted) {
				Thread.currentThread().interrupt();
			}
		}
	}
}
