package com.theclimbingnight.dm.service;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

@ExtendWith(MockitoExtension.class)
class DmMediaCleanupJobRowIsolationTest {

	private static final Instant NOW = Instant.parse("2026-12-01T12:00:00Z");

	@Mock DmMediaRepository medias;
	@Mock PlatformTransactionManager transactionManager;

	private static DmMedia uploading(long uploader) {
		return DmMedia.start(1L, uploader, "11111111-1111-1111-1111-11111111111" + uploader, "uploads/" + uploader,
				"dm/l" + uploader, "dm/s" + uploader, 10L);
	}

	@Test
	void 한_행이_실패해도_다른_행은_각자_트랜잭션으로_지운다() {
		// given
		given(transactionManager.getTransaction(any())).willAnswer(i -> new SimpleTransactionStatus());
		DmMedia first = uploading(1L);
		DmMedia third = uploading(3L);
		given(medias.findIdsByStatusCreatedBefore(eq(DmMediaStatus.UPLOADING), any())).willReturn(List.of(1L, 2L, 3L));
		given(medias.findByIdForUpdate(1L)).willReturn(Optional.of(first));
		given(medias.findByIdForUpdate(2L)).willThrow(new IllegalStateException("잠금 실패"));
		given(medias.findByIdForUpdate(3L)).willReturn(Optional.of(third));
		DmMediaCleanupJob job = new DmMediaCleanupJob(medias, Clock.fixed(NOW, ZoneOffset.UTC),
				new TransactionTemplate(transactionManager));

		// when
		job.run();

		// then
		verify(medias).delete(first);
		verify(medias).delete(third);
		verify(transactionManager, times(2)).commit(any(TransactionStatus.class));
		verify(transactionManager, times(1)).rollback(any(TransactionStatus.class));
	}

	@Test
	void 잠근_뒤_UPLOADING이_아니면_지우지_않는다() {
		// given
		given(transactionManager.getTransaction(any())).willAnswer(i -> new SimpleTransactionStatus());
		DmMedia completed = uploading(1L);
		completed.markProcessing();
		given(medias.findIdsByStatusCreatedBefore(eq(DmMediaStatus.UPLOADING), any())).willReturn(List.of(1L));
		given(medias.findByIdForUpdate(1L)).willReturn(Optional.of(completed));
		DmMediaCleanupJob job = new DmMediaCleanupJob(medias, Clock.fixed(NOW, ZoneOffset.UTC),
				new TransactionTemplate(transactionManager));

		// when
		job.run();

		// then
		verify(medias, never()).delete(any(DmMedia.class));
	}
}
