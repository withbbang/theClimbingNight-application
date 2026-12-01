package com.theclimbingnight.media.worker;

import static com.theclimbingnight.media.worker.WorkerFixtures.NOW;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.storage.MediaStorage;
import java.io.ByteArrayInputStream;
import java.nio.file.Path;
import java.time.Clock;
import java.time.ZoneOffset;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class DmProcessJobHandlerTest {

	@TempDir Path workDir;

	private static final String ORIGINAL = "dm/2026/11/11.jpg";

	@Mock MediaStorage storage;
	@Mock OriginalStore originals;
	@Mock ImageTranscoder transcoder;
	@Mock DmMediaRepository medias;

	private DmProcessJobHandler handler;
	private DmMedia media;

	@BeforeEach
	void setUp() throws Exception {
		handler = new DmProcessJobHandler(storage, originals, transcoder, medias, WorkerFixtures.tx(),
				Clock.fixed(NOW, ZoneOffset.UTC), workDir);
		media = WorkerFixtures.dmMedia(11L, DmMediaStatus.PROCESSING);
		lenient().when(medias.findById(11L)).thenReturn(Optional.of(media));
		lenient().when(medias.findByIdForUpdate(11L)).thenReturn(Optional.of(media));
		lenient().when(storage.openUpload("uploads/u11.jpg")).thenReturn(new ByteArrayInputStream(new byte[10]));
		lenient().when(originals.saveDm(eq(11L), any(), eq(NOW))).thenReturn(ORIGINAL);
		lenient().when(transcoder.transcode(any(), any()))
				.thenAnswer(inv -> WorkerFixtures.transcoded(inv.getArgument(1, Path.class)));
	}

	@Test
	void 정상이면_비공개로_두_장을_올리고_READY와_크기를_기록하고_업로드를_지운다() throws Exception {
		// when
		handler.handle(WorkerFixtures.dmJob(MediaJobKind.PROCESS, 11L, 0));

		// then
		verify(storage).putPrivate(eq("dm/k11/l.webp"), any(), eq("image/webp"));
		verify(storage).putPrivate(eq("dm/k11/s.webp"), any(), eq("image/webp"));
		verify(storage).deleteUpload("uploads/u11.jpg");
		verify(storage, never()).deletePrivate(anyString());
		assertThat(media.getStatus()).isEqualTo(DmMediaStatus.READY);
		assertThat(media.getWidth()).isEqualTo(1080);
		assertThat(media.getHeight()).isEqualTo(810);
		assertThat(media.getOriginalPath()).isEqualTo(ORIGINAL);
		assertThat(media.getMessageId()).isNull();
	}

	@Test
	void 재시도는_이미_기록한_원본_경로에_다시_쓴다() throws Exception {
		// given
		media.recordOriginal("dm/2026/10/11.jpg");
		given(originals.saveAt(eq("dm/2026/10/11.jpg"), eq(11L), any())).willReturn("dm/2026/10/11.jpg");

		// when
		handler.handle(WorkerFixtures.dmJob(MediaJobKind.PROCESS, 11L, 1));

		// then
		verify(originals, never()).saveDm(anyLong(), any(), any());
		assertThat(media.getOriginalPath()).isEqualTo("dm/2026/10/11.jpg");
	}

	@Test
	void 처리_중_REMOVED가_되면_방금_올린_두_개를_지우고_READY로_바꾸지_않는다() throws Exception {
		// given: 둘째를 올리는 동안 사진이 내려졌다
		lenient().doAnswer(inv -> {
			if (inv.getArgument(0).equals("dm/k11/s.webp")) {
				media.markRemoved();
			}
			return null;
		}).when(storage).putPrivate(anyString(), any(), anyString());

		// when
		handler.handle(WorkerFixtures.dmJob(MediaJobKind.PROCESS, 11L, 0));

		// then
		assertThat(media.getStatus()).isEqualTo(DmMediaStatus.REMOVED);
		verify(storage).deletePrivate("dm/k11/l.webp");
		verify(storage).deletePrivate("dm/k11/s.webp");
		verify(storage, never()).deleteUpload(anyString());
	}

	@Test
	void 지난_시도가_READY까지_기록했으면_업로드만_지운다() throws Exception {
		// given
		ReflectionTestUtils.setField(media, "status", DmMediaStatus.READY);

		// when
		handler.handle(WorkerFixtures.dmJob(MediaJobKind.PROCESS, 11L, 1));

		// then
		verify(storage).deleteUpload("uploads/u11.jpg");
		verify(storage, never()).putPrivate(anyString(), any(), anyString());
		verifyNoInteractions(originals, transcoder);
	}

	@Test
	void PROCESSING이_아니면_받지도_않는다() throws Exception {
		// given
		media.markRemoved();

		// when
		handler.handle(WorkerFixtures.dmJob(MediaJobKind.PROCESS, 11L, 0));

		// then
		verifyNoInteractions(storage, originals, transcoder);
	}

	@Test
	void 사진_행이_없으면_아무것도_안_한다() throws Exception {
		// given
		given(medias.findById(99L)).willReturn(Optional.empty());

		// when
		handler.handle(WorkerFixtures.dmJob(MediaJobKind.PROCESS, 99L, 0));

		// then
		verifyNoInteractions(storage, originals, transcoder);
	}

	@Test
	void 올리다_실패하면_두_키를_지우고_예외를_그대로_던진다() throws Exception {
		// given
		lenient().doAnswer(inv -> {
			if (inv.getArgument(0).equals("dm/k11/s.webp")) {
				throw new IllegalStateException("R2 503");
			}
			return null;
		}).when(storage).putPrivate(anyString(), any(), anyString());

		// when
		Throwable thrown = catchThrowable(() -> handler.handle(WorkerFixtures.dmJob(MediaJobKind.PROCESS, 11L, 0)));

		// then
		assertThat(thrown).hasMessage("R2 503");
		verify(storage).deletePrivate("dm/k11/l.webp");
		verify(storage).deletePrivate("dm/k11/s.webp");
		verify(storage, never()).deleteUpload(anyString());
		assertThat(media.getStatus()).isEqualTo(DmMediaStatus.PROCESSING);
	}
}
