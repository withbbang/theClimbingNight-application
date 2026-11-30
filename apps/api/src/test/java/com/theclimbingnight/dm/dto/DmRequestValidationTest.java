package com.theclimbingnight.dm.dto;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import org.junit.jupiter.api.Test;

class DmRequestValidationTest {

	private static final String UUID = "123e4567-e89b-12d3-a456-426614174000";

	private final Validator validator = Validation.buildDefaultValidatorFactory().getValidator();

	@Test
	void valid_text_passes_and_is_stripped() {
		DmTextSendRequest request = new DmTextSendRequest(UUID, "  안녕  ");
		assertThat(validator.validate(request)).isEmpty();
		assertThat(request.normalizedBody()).isEqualTo("안녕");
	}

	@Test
	void blank_body_is_violation() {
		assertThat(validator.validate(new DmTextSendRequest(UUID, "   \n "))).isNotEmpty();
		assertThat(validator.validate(new DmTextSendRequest(UUID, null))).isNotEmpty();
	}

	@Test
	void body_over_1000_is_violation_and_1000_passes() {
		assertThat(validator.validate(new DmTextSendRequest(UUID, "a".repeat(1001)))).isNotEmpty();
		assertThat(validator.validate(new DmTextSendRequest(UUID, "a".repeat(1000)))).isEmpty();
		assertThat(validator.validate(new DmTextSendRequest(UUID, " " + "a".repeat(1000) + " "))).isEmpty();
	}

	@Test
	void body_length_counts_code_points_so_emoji_are_single() {
		String emoji = "\uD83D\uDE00";
		assertThat(validator.validate(new DmTextSendRequest(UUID, emoji.repeat(1000)))).isEmpty();
		assertThat(validator.validate(new DmTextSendRequest(UUID, emoji.repeat(1001)))).isNotEmpty();
	}

	@Test
	void invalid_client_message_id_is_violation() {
		assertThat(validator.validate(new DmTextSendRequest("not-a-uuid", "hi"))).isNotEmpty();
		assertThat(validator.validate(new DmTextSendRequest(null, "hi"))).isNotEmpty();
		assertThat(validator.validate(new DmTextSendRequest(UUID + "0", "hi"))).isNotEmpty();
		assertThat(validator.validate(new DmTextSendRequest("g23e4567-e89b-12d3-a456-426614174000", "hi")))
				.isNotEmpty();
	}
}
