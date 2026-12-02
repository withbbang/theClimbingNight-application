package com.theclimbingnight.user.role;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface RoleChangeLogRepository extends JpaRepository<RoleChangeLog, Long> {

	Page<RoleChangeLog> findAllByOrderByIdDesc(Pageable pageable);
}
