package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import com.theclimbingnight.dm.dto.DmAdminMessageResponse;
import com.theclimbingnight.dm.dto.DmImageResponse;
import com.theclimbingnight.dm.dto.DmMessageResponse;
import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.media.MediaProperties;
import com.theclimbingnight.media.storage.MediaStorage;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.service.UserAvatars;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

class DmMessageMapperTest {

	private static final Instant NOW = Instant.parse("2026-12-01T00:00:00Z");
	private static final String CID = "123e4567-e89b-12d3-a456-426614174000";

	private final UserRepository users = mock(UserRepository.class);
	private final UserAvatars avatars = mock(UserAvatars.class);
	private final DmMediaRepository medias = mock(DmMediaRepository.class);
	private final MediaStorage storage = mock(MediaStorage.class);
	private final Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);

	@BeforeEach
	void setUp() {
		given(users.findAllById(anyCollection())).willReturn(List.of());
		given(avatars.of(anyCollection())).willReturn(new HashMap<>());
		given(storage.presignPrivateGet(org.mockito.ArgumentMatchers.anyString(),
				org.mockito.ArgumentMatchers.any(Duration.class)))
				.willAnswer(inv -> URI.create("https://r2/" + inv.getArgument(0)));
	}

	private DmMessageMapper mapper(boolean r2) {
		String v = r2 ? "x" : "";
		MediaProperties props = new MediaProperties(false, v, v, v, v, v, v, null);
		return new DmMessageMapper(users, avatars, medias, new DmImageUrls(storage, props, clock));
	}

	private static DmMedia media(long id, boolean ready) {
		DmMedia m = DmMedia.start(1, 3, CID, "uploads/" + id + ".jpg", "dm/" + id + "/l.webp", "dm/" + id + "/s.webp",
				10);
		ReflectionTestUtils.setField(m, "id", id);
		if (ready) {
			m.markReady(1080, 720);
		}
		return m;
	}

	private static DmMessage imageMessage(long id, long mediaId) {
		DmMessage m = DmMessage.image(1, 3, mediaId, CID);
		ReflectionTestUtils.setField(m, "id", id);
		ReflectionTestUtils.setField(m, "createdAt", NOW);
		return m;
	}

	@Test
	void visibleImageGetsMemberUrls() {
		given(medias.findAllById(anyCollection())).willReturn(List.of(media(5, true)));

		DmMessageResponse r = mapper(true).toResponses(List.of(imageMessage(1, 5)), 3L).get(0);

		DmImageResponse image = r.image();
		assertThat(image.largeUrl()).isEqualTo("https://r2/dm/5/l.webp");
		assertThat(image.smallUrl()).isEqualTo("https://r2/dm/5/s.webp");
		assertThat(image.width()).isEqualTo(1080);
		assertThat(image.height()).isEqualTo(720);
		assertThat(image.urlExpiresAt().toInstant()).isEqualTo(NOW.plus(Duration.ofHours(1)));
	}

	@Test
	void hiddenOrDeletedImageHasNoImageNorBody() {
		DmMessage pending = imageMessage(1, 5);
		pending.hide(true);
		DmMessage hidden = imageMessage(2, 5);
		hidden.hide(false);
		DmMessage deleted = imageMessage(3, 5);
		deleted.delete(NOW);
		given(medias.findAllById(anyCollection())).willReturn(List.of(media(5, true)));

		List<DmMessageResponse> rs = mapper(true).toResponses(List.of(pending, hidden, deleted), 3L);

		assertThat(rs).allSatisfy(r -> {
			assertThat(r.image()).isNull();
			assertThat(r.body()).isNull();
		});
	}

	@Test
	void notReadyMediaHasNoImage() {
		given(medias.findAllById(anyCollection())).willReturn(List.of(media(5, false)));

		assertThat(mapper(true).toResponses(List.of(imageMessage(1, 5)), 3L).get(0).image()).isNull();
	}

	@Test
	void looksUpMediaOnce() {
		List<DmMessage> messages = new ArrayList<>();
		List<DmMedia> found = new ArrayList<>();
		for (int i = 0; i < 20; i++) {
			if (i < 5) {
				messages.add(imageMessage(i + 1, 100 + i));
				found.add(media(100 + i, true));
			} else {
				DmMessage text = DmMessage.text(1, 3, "hi", CID);
				ReflectionTestUtils.setField(text, "id", (long) i + 1);
				ReflectionTestUtils.setField(text, "createdAt", NOW);
				messages.add(text);
			}
		}
		given(medias.findAllById(anyCollection())).willReturn(found);

		List<DmMessageResponse> rs = mapper(true).toResponses(messages, 3L);

		verify(medias, times(1)).findAllById(anyCollection());
		assertThat(rs.stream().filter(r -> r.image() != null)).hasSize(5);
		assertThat(rs.get(10).image()).isNull();
	}

	@Test
	void noImageWhenR2Disabled() {
		given(medias.findAllById(anyCollection())).willReturn(List.of(media(5, true)));

		assertThat(mapper(false).toResponses(List.of(imageMessage(1, 5)), 3L).get(0).image()).isNull();
	}

	@Test
	void adminSeesFiveMinuteUrlEvenWhenDeletedOrHidden() {
		DmMessage deleted = imageMessage(1, 5);
		deleted.delete(NOW);
		DmMessage hidden = imageMessage(2, 5);
		hidden.hide(false);
		given(medias.findAllById(anyCollection())).willReturn(List.of(media(5, true)));

		List<DmAdminMessageResponse> rs = mapper(true).toAdminResponses(List.of(deleted, hidden));

		assertThat(rs).allSatisfy(r -> {
			assertThat(r.image()).isNotNull();
			assertThat(r.image().urlExpiresAt().toInstant()).isEqualTo(NOW.plus(Duration.ofMinutes(5)));
		});
	}

	@Test
	void adminGetsNoImageWhenRemoved() {
		DmMedia removed = media(5, true);
		removed.markRemoved();
		given(medias.findAllById(anyCollection())).willReturn(List.of(removed));

		assertThat(mapper(true).toAdminResponses(List.of(imageMessage(1, 5))).get(0).image()).isNull();
	}

	@Test
	void textMessageHasNoImage() {
		DmMessage text = DmMessage.text(1, 3, "hi", CID);
		ReflectionTestUtils.setField(text, "id", 1L);
		ReflectionTestUtils.setField(text, "createdAt", NOW);

		assertThat(mapper(true).toResponses(List.of(text), 3L).get(0).image()).isNull();
		assertThat(mapper(true).toAdminResponses(List.of(text)).get(0).image()).isNull();
	}
}
