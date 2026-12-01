package com.theclimbingnight.media.worker;

import com.theclimbingnight.common.TimeZones;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.regex.Pattern;

/**
 * NAS의 원본 사진·영상 폴더. DB에는 루트 기준 상대 경로 {@code yyyy/MM/{postMediaId}.jpg}(영상은 {@code .mp4})만 둔다. 프로필 사진은 파일 이름이
 * 게시물 사진과 겹치지 않게 {@code profile/yyyy/MM/{profileImageId}.jpg}에 둔다.
 * 상대 경로가 루트 밖을 가리키면({@code ..}, 절대 경로) 거부한다.
 */
public class OriginalStore {

	private static final DateTimeFormatter MONTH_DIR = DateTimeFormatter.ofPattern("yyyy/MM").withZone(TimeZones.KST);

	private static final String PROFILE_DIR = "profile/";

	private static final String DM_DIR = "dm/";

	private static final Pattern EXTENSION = Pattern.compile("[a-z0-9]{1,8}");

	private final Path root;

	public OriginalStore(Path root) {
		this.root = root.toAbsolutePath().normalize();
	}

	/** 사진 원본. {@code save(mediaId, "jpg", in, now)}와 같다. */
	public String save(long mediaId, InputStream in, Instant now) throws IOException {
		return save(mediaId, "jpg", in, now);
	}

	/**
	 * {@code yyyy/MM/{mediaId}.{extension}}에 저장한다(영상은 "mp4"). 같은 폴더의 임시 파일에 다 쓴 뒤 옮겨서, 중간에 끊겨도
	 * 반쯤 쓴 원본이 남지 않게 한다. 확장자는 영문 소문자·숫자만 받는다.
	 */
	public String save(long mediaId, String extension, InputStream in, Instant now) throws IOException {
		if (extension == null || !EXTENSION.matcher(extension).matches()) {
			throw new IllegalArgumentException("원본 확장자 형식 오류");
		}
		return write(MONTH_DIR.format(now) + "/" + mediaId + "." + extension, mediaId, in);
	}

	/** {@link #save}와 같이 임시 파일에 쓴 뒤 옮긴다. */
	public String saveProfile(long profileImageId, InputStream in, Instant now) throws IOException {
		return write(PROFILE_DIR + MONTH_DIR.format(now) + "/" + profileImageId + ".jpg", profileImageId, in);
	}

	/** DM 사진 원본. 게시물·프로필과 폴더를 나눈다. */
	public String saveDm(long dmMediaId, InputStream in, Instant now) throws IOException {
		return write(DM_DIR + MONTH_DIR.format(now) + "/" + dmMediaId + ".jpg", dmMediaId, in);
	}

	/**
	 * 이미 기록한 경로에 다시 쓴다(게시물·프로필 공통). 재시도가 달을 넘겨도 새 파일을 만들어 먼저 쓴 원본(영상은 최대
	 * 150MB)을 버려두지 않게 한다.
	 */
	public String saveAt(String relativePath, long id, InputStream in) throws IOException {
		return write(relativePath, id, in);
	}

	private String write(String relative, long id, InputStream in) throws IOException {
		Path target = resolve(relative);
		Files.createDirectories(target.getParent());
		Path temp = Files.createTempFile(target.getParent(), id + "-", ".part");
		try {
			Files.copy(in, temp, StandardCopyOption.REPLACE_EXISTING);
			Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
		} finally {
			Files.deleteIfExists(temp);
		}
		return relative;
	}

	/** 호출한 쪽이 닫는다. */
	public InputStream open(String relativePath) throws IOException {
		return Files.newInputStream(resolve(relativePath));
	}

	public boolean exists(String relativePath) {
		return Files.isRegularFile(resolve(relativePath));
	}

	/** 없어도 성공한다. */
	public void delete(String relativePath) throws IOException {
		Files.deleteIfExists(resolve(relativePath));
	}

	private Path resolve(String relativePath) {
		Path relative = Path.of(relativePath);
		Path resolved = root.resolve(relative).normalize();
		if (relative.isAbsolute() || !resolved.startsWith(root) || resolved.equals(root)) {
			throw new IllegalArgumentException("원본 경로가 루트 밖입니다");
		}
		return resolved;
	}
}
