package com.theclimbingnight.user.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.profile.dto.ProfileImageUrls;
import com.theclimbingnight.user.dto.UserSearchResponse;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.util.List;
import java.util.Map;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class UserSearchService {

	private static final int MIN_LENGTH = 2;

	private final UserRepository users;
	private final UserAvatars avatars;

	public UserSearchService(UserRepository users, UserAvatars avatars) {
		this.users = users;
		this.avatars = avatars;
	}

	public List<UserSearchResponse> search(long viewerId, String nickname, int size) {
		String query = nickname == null ? "" : nickname.strip();
		if (query.codePointCount(0, query.length()) < MIN_LENGTH) {
			throw new BusinessException(ErrorCode.COMMON_VALIDATION_FAILED);
		}
		String pattern = escape(query) + "%";
		List<User> found = users.searchByNicknamePrefix(pattern, viewerId, PageRequest.of(0, size));
		Map<Long, ProfileImageUrls> urls = avatars.of(found.stream().map(User::getId).toList());
		return found.stream()
				.map(u -> new UserSearchResponse(u.getId(), u.getNickname(), UserAvatars.smallUrl(urls, u.getId())))
				.toList();
	}

	/** LIKE 와일드카드(`%`, `_`)와 이스케이프 문자 `!`를 글자 그대로 찾도록 이스케이프한다. */
	private static String escape(String value) {
		return value.replace("!", "!!").replace("%", "!%").replace("_", "!_");
	}
}
