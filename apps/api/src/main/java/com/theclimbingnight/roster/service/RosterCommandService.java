package com.theclimbingnight.roster.service;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import com.theclimbingnight.roster.dto.RosterMemberResponse;
import com.theclimbingnight.roster.entity.RosterMember;
import com.theclimbingnight.roster.repository.RosterMemberRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class RosterCommandService {

	private final RosterMemberRepository rosterMemberRepository;

	public RosterCommandService(RosterMemberRepository rosterMemberRepository) {
		this.rosterMemberRepository = rosterMemberRepository;
	}

	/**
	 * 메모를 바꾼다. strip() 뒤 빈 값이면 null로 저장한다. 없는 명부는 COMMON_NOT_FOUND. 행을 잠그고 읽어, 동시에 커밋된 승인
	 * 연결(user_id)을 전체 열 UPDATE가 낡은 값으로 덮지 않게 한다.
	 */
	@Transactional
	public RosterMemberResponse updateNote(long id, String note) {
		RosterMember member = rosterMemberRepository.findByIdForUpdate(id)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		String stripped = note == null ? null : note.strip();
		member.changeNote(stripped == null || stripped.isEmpty() ? null : stripped);
		return RosterMemberResponse.from(member);
	}
}
