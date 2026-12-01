package com.theclimbingnight.media.worker;

import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;

import com.theclimbingnight.dm.entity.DmMediaStatus;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.media.job.MediaJobKind;
import com.theclimbingnight.media.storage.MediaStorage;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class DmDeleteMediaJobHandlerTest {

	@Mock MediaStorage storage;
	@Mock DmMediaRepository medias;

	@Test
	void 비공개_결과물_두_개와_업로드만_지운다() throws Exception {
		// given
		given(medias.findById(11L))
				.willReturn(Optional.of(WorkerFixtures.dmMedia(11L, DmMediaStatus.REMOVED)));
		DmDeleteMediaJobHandler handler = new DmDeleteMediaJobHandler(storage, medias, WorkerFixtures.tx());

		// when
		handler.handle(WorkerFixtures.dmJob(MediaJobKind.DELETE_MEDIA, 11L, 0));

		// then
		verify(storage).deletePrivate("dm/k11/l.webp");
		verify(storage).deletePrivate("dm/k11/s.webp");
		verify(storage).deleteUpload("uploads/u11.jpg");
		verifyNoMoreInteractions(storage);
	}

	@Test
	void 사진_행이_없으면_아무것도_안_한다() throws Exception {
		// given
		given(medias.findById(11L)).willReturn(Optional.empty());
		DmDeleteMediaJobHandler handler = new DmDeleteMediaJobHandler(storage, medias, WorkerFixtures.tx());

		// when
		handler.handle(WorkerFixtures.dmJob(MediaJobKind.DELETE_MEDIA, 11L, 0));

		// then
		verifyNoInteractions(storage);
	}
}
