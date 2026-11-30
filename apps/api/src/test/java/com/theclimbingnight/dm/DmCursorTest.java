package com.theclimbingnight.dm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import org.junit.jupiter.api.Test;

class DmCursorTest {

	@Test
	void round_trip() {
		String encoded = DmCursor.encode(42L);

		assertThat(DmCursor.decode(encoded)).contains(42L);
		assertThat(encoded).matches("[A-Za-z0-9_-]+");
	}

	@Test
	void empty_is_empty() {
		assertThat(DmCursor.decode(null)).isEmpty();
		assertThat(DmCursor.decode("")).isEmpty();
	}

	@Test
	void broken_is_400() {
		for (String broken : new String[] {"!!!", "YWJj", "LTU"}) {
			assertThatThrownBy(() -> DmCursor.decode(broken)).isInstanceOfSatisfying(BusinessException.class, e -> {
				assertThat(e.getErrorCode()).isEqualTo(ErrorCode.COMMON_VALIDATION_FAILED);
				assertThat(e.getFields()).extracting("field").containsExactly("cursor");
			});
		}
	}
}
