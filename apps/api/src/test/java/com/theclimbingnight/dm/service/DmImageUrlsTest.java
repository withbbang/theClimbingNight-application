package com.theclimbingnight.dm.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import com.theclimbingnight.dm.dto.DmImageResponse;
import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.media.MediaProperties;
import com.theclimbingnight.media.storage.MediaStorage;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

class DmImageUrlsTest {

	private static final Instant NOW = Instant.parse("2026-12-01T00:00:00Z");
	private final MediaStorage storage = mock(MediaStorage.class);
	private final Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);

	private static MediaProperties props(boolean on) {
		String v = on ? "x" : "";
		return new MediaProperties(false, v, v, v, v, v, v, null);
	}

	private static DmMedia ready() {
		DmMedia media = DmMedia.start(1, 2, "123e4567-e89b-12d3-a456-426614174000", "uploads/a.jpg", "dm/a/l.webp",
				"dm/a/s.webp", 100);
		ReflectionTestUtils.setField(media, "id", 5L);
		media.markReady(1080, 720);
		return media;
	}

	@Test
	void buildsUrlsAndExpiryFromClock() {
		given(storage.presignPrivateGet("dm/a/l.webp", Duration.ofHours(1))).willReturn(URI.create("https://r2/l"));
		given(storage.presignPrivateGet("dm/a/s.webp", Duration.ofHours(1))).willReturn(URI.create("https://r2/s"));

		Optional<DmImageResponse> result = new DmImageUrls(storage, props(true), clock).of(ready(),
				DmImageUrls.MEMBER_TTL);

		assertThat(result).hasValueSatisfying(i -> {
			assertThat(i.mediaId()).isEqualTo(5L);
			assertThat(i.width()).isEqualTo(1080);
			assertThat(i.height()).isEqualTo(720);
			assertThat(i.largeUrl()).isEqualTo("https://r2/l");
			assertThat(i.smallUrl()).isEqualTo("https://r2/s");
			assertThat(i.urlExpiresAt().toInstant()).isEqualTo(NOW.plus(Duration.ofHours(1)));
		});
	}

	@Test
	void emptyWhenR2Disabled() {
		assertThat(new DmImageUrls(storage, props(false), clock).of(ready(), DmImageUrls.ADMIN_TTL)).isEmpty();
		verifyNoInteractions(storage);
	}

	@Test
	void ttlConstants() {
		assertThat(DmImageUrls.MEMBER_TTL).isEqualTo(Duration.ofHours(1));
		assertThat(DmImageUrls.ADMIN_TTL).isEqualTo(Duration.ofMinutes(5));
	}
}
