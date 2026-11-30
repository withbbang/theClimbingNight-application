package com.theclimbingnight.dm;

import com.theclimbingnight.common.ApiResponse;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Optional;

/** DM 이전 메시지 커서. base64url(`{메시지 id}`). 앱에는 불투명 문자열이다. */
public final class DmCursor {

	private DmCursor() {
	}

	public static String encode(long id) {
		return Base64.getUrlEncoder().withoutPadding().encodeToString(Long.toString(id).getBytes(StandardCharsets.UTF_8));
	}

	/** 비었으면 빈 값, 깨졌으면 COMMON_VALIDATION_FAILED(field cursor). */
	public static Optional<Long> decode(String value) {
		if (value == null || value.isEmpty()) {
			return Optional.empty();
		}
		try {
			long id = Long.parseLong(new String(Base64.getUrlDecoder().decode(value), StandardCharsets.UTF_8));
			if (id < 0) {
				throw invalid();
			}
			return Optional.of(id);
		} catch (IllegalArgumentException e) {
			throw invalid();
		}
	}

	private static BusinessException invalid() {
		return new BusinessException(ErrorCode.COMMON_VALIDATION_FAILED,
				List.of(new ApiResponse.FieldReason("cursor", "올바르지 않은 커서입니다.")));
	}
}
