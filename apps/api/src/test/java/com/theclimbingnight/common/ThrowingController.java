package com.theclimbingnight.common;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.dao.DeadlockLoserDataAccessException;
import org.springframework.orm.jpa.JpaSystemException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ThrowingController {

	@GetMapping("/test/forbidden")
	void forbidden() {
		throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
	}

	@PostMapping("/test/valid")
	void valid(@Valid @RequestBody NameRequest request) {
	}

	@GetMapping("/test/boom")
	void boom() {
		throw new RuntimeException("secret");
	}

	@GetMapping("/test/cannot-acquire-lock")
	void cannotAcquireLock() {
		throw new CannotAcquireLockException("lock timeout secret");
	}

	@GetMapping("/test/deadlock")
	void deadlock() {
		throw new DeadlockLoserDataAccessException("deadlock secret", new RuntimeException());
	}

	@GetMapping("/test/jpa-lock-cause")
	void jpaLockCause() {
		throw new JpaSystemException(new RuntimeException("wrapper", new CannotAcquireLockException("inner")));
	}

	@GetMapping("/test/hibernate-pessimistic-lock")
	void hibernatePessimisticLock() {
		throw new JpaSystemException(new org.hibernate.PessimisticLockException("inner", null, "select"));
	}

	@GetMapping("/test/hibernate-lock-acquisition")
	void hibernateLockAcquisition() {
		throw new JpaSystemException(new org.hibernate.exception.LockAcquisitionException("inner", null));
	}

	@GetMapping("/test/hibernate-lock-timeout")
	void hibernateLockTimeout() {
		throw new JpaSystemException(new org.hibernate.exception.LockTimeoutException("inner", null, "select"));
	}

	@GetMapping("/test/jpa-other")
	void jpaOther() {
		throw new JpaSystemException(new RuntimeException("other secret"));
	}

	record NameRequest(@NotBlank String name) {
	}

}
