package com.theclimbingnight.dm.service;

import com.theclimbingnight.dm.dto.DmImageResponse;
import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.media.MediaProperties;
import com.theclimbingnight.media.storage.MediaStorage;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneOffset;
import java.util.Optional;
import org.springframework.stereotype.Component;

/** DM 사진의 presigned GET 주소를 만든다. 서명은 로컬 계산이라 네트워크를 쓰지 않는다. */
@Component
public class DmImageUrls {

	static final Duration MEMBER_TTL = Duration.ofHours(1);
	static final Duration ADMIN_TTL = Duration.ofMinutes(5);

	private final MediaStorage storage;
	private final MediaProperties properties;
	private final Clock clock;

	public DmImageUrls(MediaStorage storage, MediaProperties properties, Clock clock) {
		this.storage = storage;
		this.properties = properties;
		this.clock = clock;
	}

	/** R2가 꺼져 있거나 크기가 아직 없으면 빈 값. */
	public Optional<DmImageResponse> of(DmMedia media, Duration ttl) {
		if (!properties.enabled() || media.getWidth() == null || media.getHeight() == null) {
			return Optional.empty();
		}
		return Optional.of(new DmImageResponse(media.getId(), media.getWidth(), media.getHeight(),
				storage.presignPrivateGet(media.getLargeKey(), ttl).toString(),
				storage.presignPrivateGet(media.getSmallKey(), ttl).toString(),
				clock.instant().plus(ttl).atOffset(ZoneOffset.UTC)));
	}
}
