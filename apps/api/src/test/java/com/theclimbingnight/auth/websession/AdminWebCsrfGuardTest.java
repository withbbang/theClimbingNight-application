package com.theclimbingnight.auth.websession;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.theclimbingnight.common.BusinessException;
import com.theclimbingnight.common.ErrorCode;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

class AdminWebCsrfGuardTest {

	private final AdminWebCsrfGuard guard = new AdminWebCsrfGuard(new AdminWebProperties(true, List.of()));

	private MockHttpServletRequest request(String host, String origin, String adminWeb) {
		MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/x");
		if (host != null) {
			request.addHeader("Host", host);
		}
		if (origin != null) {
			request.addHeader("Origin", origin);
		}
		if (adminWeb != null) {
			request.addHeader("X-Admin-Web", adminWeb);
		}
		return request;
	}

	private void assertRejected(MockHttpServletRequest request, AdminWebCsrfGuard target) {
		assertThatThrownBy(() -> target.check(request)).isInstanceOfSatisfying(BusinessException.class,
				e -> assertThat(e.getErrorCode()).isEqualTo(ErrorCode.AUTH_CSRF_REJECTED));
	}

	@Test
	void 헤더와_Origin이_맞으면_통과한다() {
		assertThatCode(() -> guard.check(
				request("wildbychoice.dpdns.org", "https://wildbychoice.dpdns.org", "1"))).doesNotThrowAnyException();
	}

	@Test
	void X_Admin_Web이_없으면_403이다() {
		assertRejected(request("wildbychoice.dpdns.org", "https://wildbychoice.dpdns.org", null), guard);
		assertRejected(request("wildbychoice.dpdns.org", "https://wildbychoice.dpdns.org", "true"), guard);
	}

	@Test
	void Origin이_없으면_403이다() {
		assertRejected(request("wildbychoice.dpdns.org", null, "1"), guard);
	}

	@Test
	void Origin이_다른_호스트면_403이다() {
		assertRejected(request("wildbychoice.dpdns.org", "https://evil.example", "1"), guard);
	}

	@Test
	void http_Origin은_Host가_같아도_403이다() {
		assertRejected(request("wildbychoice.dpdns.org", "http://wildbychoice.dpdns.org", "1"), guard);
	}

	@Test
	void 추가_허용_출처면_Host와_달라도_통과한다() {
		AdminWebCsrfGuard local = new AdminWebCsrfGuard(new AdminWebProperties(false, List.of("http://localhost:3000")));

		assertThatCode(() -> local.check(request("localhost:8080", "http://localhost:3000", "1")))
				.doesNotThrowAnyException();
	}

	@Test
	void GET은_검사하지_않는다() {
		assertThat(guard.needsCheck("GET")).isFalse();
		assertThat(guard.needsCheck("HEAD")).isFalse();
		assertThat(guard.needsCheck("OPTIONS")).isFalse();
		assertThat(guard.needsCheck("POST")).isTrue();
		assertThat(guard.needsCheck("DELETE")).isTrue();
	}
}
