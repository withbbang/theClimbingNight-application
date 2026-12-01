package com.theclimbingnight.media.worker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.media.job.MediaJobKind;
import java.nio.file.Path;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class DmPurgeOriginalJobHandlerTest {

	@Mock OriginalStore originals;
	@Mock DmMediaRepository medias;
	@TempDir Path root;

	@Test
	void 원본을_지우고_원본_경로를_비운다() throws Exception {
		// given
		DmMedia media = WorkerFixtures.dmMedia(11L, DmMediaStatus.REMOVED);
		media.recordOriginal("dm/2026/11/11.jpg");
		given(medias.findById(11L)).willReturn(Optional.of(media));
		DmPurgeOriginalJobHandler handler = new DmPurgeOriginalJobHandler(originals, medias, WorkerFixtures.tx());

		// when
		handler.handle(WorkerFixtures.dmJob(MediaJobKind.PURGE_ORIGINAL, 11L, 0));

		// then
		verify(originals).delete("dm/2026/11/11.jpg");
		assertThat(media.getOriginalPath()).isNull();
	}

	@Test
	void 파일이_이미_없어도_성공한다() throws Exception {
		// given
		DmMedia media = WorkerFixtures.dmMedia(11L, DmMediaStatus.REMOVED);
		media.recordOriginal("dm/2026/11/11.jpg");
		given(medias.findById(11L)).willReturn(Optional.of(media));
		DmPurgeOriginalJobHandler handler = new DmPurgeOriginalJobHandler(new OriginalStore(root), medias,
				WorkerFixtures.tx());

		// when
		handler.handle(WorkerFixtures.dmJob(MediaJobKind.PURGE_ORIGINAL, 11L, 0));

		// then
		assertThat(media.getOriginalPath()).isNull();
	}

	@Test
	void 원본_경로가_없으면_아무것도_안_한다() throws Exception {
		// given
		given(medias.findById(11L)).willReturn(Optional.of(WorkerFixtures.dmMedia(11L, DmMediaStatus.REMOVED)));
		DmPurgeOriginalJobHandler handler = new DmPurgeOriginalJobHandler(originals, medias, WorkerFixtures.tx());

		// when
		handler.handle(WorkerFixtures.dmJob(MediaJobKind.PURGE_ORIGINAL, 11L, 0));

		// then
		verifyNoInteractions(originals);
	}
}
