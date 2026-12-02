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

	/** 메모를 바꾼다. strip() 뒤 빈 값이면 null로 저장한다. 없는 명부는 COMMON_NOT_FOUND. */
	@Transactional
	public RosterMemberResponse updateNote(long id, String note) {
		RosterMember member = rosterMemberRepository.findById(id)
				.orElseThrow(() -> new BusinessException(ErrorCode.COMMON_NOT_FOUND));
		String stripped = note == null ? null : note.strip();
		member.changeNote(stripped == null || stripped.isEmpty() ? null : stripped);
		return RosterMemberResponse.from(member);
	}
}
