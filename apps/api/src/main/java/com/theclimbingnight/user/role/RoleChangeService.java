package com.theclimbingnight.user.role;

import com.theclimbingnight.auth.websession.WebSessionService;
import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.common.PageResponse;
import com.theclimbingnight.roster.repository.RosterMemberRepository;
import com.theclimbingnight.user.entity.Role;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import com.theclimbingnight.user.role.dto.RoleChangeLogResponse;
import com.theclimbingnight.user.role.dto.RoleChangeResponse;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 운영진이 회원 등급을 MEMBER↔ADMIN으로 바꾸고 기록을 남긴다. */
@Service
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@Transactional(readOnly = true)
public class RoleChangeService {

	private final UserRepository users;
	private final RosterMemberRepository roster;
	private final RoleChangeLogRepository logs;
	private final WebSessionService webSessions;

	public RoleChangeService(UserRepository users, RosterMemberRepository roster, RoleChangeLogRepository logs,
			WebSessionService webSessions) {
		this.users = users;
		this.roster = roster;
		this.logs = logs;
		this.webSessions = webSessions;
	}

	/**
	 * 활성 ADMIN 전부와 대상을 한 번에 id 오름차순으로 잠근 뒤 판정한다. 호출자 확인도 잠근 행으로 해서, 서로를 동시에 강등하면
	 * 뒤에 온 쪽은 이미 운영진이 아니어서 거절된다.
	 */
	@Transactional
	public RoleChangeResponse change(long actorId, long targetId, Role to) {
		if (to != Role.ADMIN && to != Role.MEMBER) {
			throw new BusinessException(ErrorCode.COMMON_VALIDATION_FAILED);
		}
		List<User> locked = users.findActiveAdminsAndUserForUpdate(targetId);
		List<User> activeAdmins = locked.stream().filter(RoleChangeService::isActiveAdmin).toList();
		if (activeAdmins.stream().noneMatch(u -> u.getId() == actorId)) {
			throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
		}
		if (actorId == targetId) {
			throw new BusinessException(ErrorCode.USER_ROLE_SELF);
		}
		User target = locked.stream().filter(u -> u.getId() == targetId && u.isActive()).findFirst()
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		Role from = target.getRole();
		if (from == to) {
			throw new BusinessException(ErrorCode.USER_ROLE_UNCHANGED);
		}
		if (to == Role.ADMIN) {
			if (from != Role.MEMBER || roster.findByUserId(targetId).isEmpty()) {
				throw new BusinessException(ErrorCode.USER_ROLE_NOT_MEMBER);
			}
		} else {
			// MEMBER로는 ADMIN만 내린다. USER→MEMBER는 명부 연결이 필요해 가입 승인 흐름으로만 한다.
			if (from != Role.ADMIN) {
				throw new BusinessException(ErrorCode.USER_ROLE_NOT_MEMBER);
			}
			if (activeAdmins.stream().noneMatch(u -> u.getId() != targetId)) {
				throw new BusinessException(ErrorCode.USER_ROLE_LAST_ADMIN);
			}
			webSessions.logoutAll(targetId);
		}
		target.changeRole(to);
		logs.save(RoleChangeLog.of(actorId, targetId, from, to));
		return new RoleChangeResponse(targetId, to);
	}

	/** 등급 변경 기록을 최신순으로. */
	public PageResponse<RoleChangeLogResponse> logs(int page, int size) {
		Page<RoleChangeLog> found = logs.findAllByOrderByIdDesc(PageRequest.of(page, size));
		Set<Long> ids = new HashSet<>();
		found.forEach(log -> {
			ids.add(log.getActorUserId());
			ids.add(log.getTargetUserId());
		});
		Map<Long, User> byId = ids.isEmpty() ? Map.of()
				: users.findAllById(ids).stream().collect(Collectors.toMap(User::getId, Function.identity()));
		return PageResponse.from(found, log -> new RoleChangeLogResponse(log.getId(), log.getActorUserId(),
				nickname(byId.get(log.getActorUserId())), log.getTargetUserId(),
				nickname(byId.get(log.getTargetUserId())), log.getFromRole(), log.getToRole(),
				log.getCreatedAt().atOffset(ZoneOffset.UTC)));
	}

	private static String nickname(User user) {
		return user != null && user.isActive() ? user.getNickname() : null;
	}

	private static boolean isActiveAdmin(User user) {
		return user.isActive() && user.getRole() == Role.ADMIN;
	}
}
