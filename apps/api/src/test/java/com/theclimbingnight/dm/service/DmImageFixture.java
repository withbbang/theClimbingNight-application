package com.theclimbingnight.dm.service;

import com.theclimbingnight.dm.entity.DmMedia;
import com.theclimbingnight.dm.entity.DmMessage;
import com.theclimbingnight.dm.entity.DmRoom;
import com.theclimbingnight.dm.entity.DmRoomMember;
import com.theclimbingnight.dm.repository.DmMediaRepository;
import com.theclimbingnight.dm.repository.DmMessageRepository;
import com.theclimbingnight.dm.repository.DmRoomMemberRepository;
import com.theclimbingnight.dm.repository.DmRoomRepository;
import com.theclimbingnight.media.job.MediaJob;
import com.theclimbingnight.media.job.MediaJobRepository;
import com.theclimbingnight.media.job.MediaTargetType;
import com.theclimbingnight.moderation.repository.UserBlockRepository;
import com.theclimbingnight.user.entity.User;
import com.theclimbingnight.user.repository.UserRepository;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** 게시기 테스트가 커밋해 쓰는 행(사용자·방·사진)을 만들고 끝에 지운다. */
class DmImageFixture {

	private final UserRepository users;
	private final DmRoomRepository rooms;
	private final DmRoomMemberRepository members;
	private final DmMessageRepository messages;
	private final DmMediaRepository medias;
	private final MediaJobRepository jobs;
	private final UserBlockRepository blocks;
	private final Clock clock;

	private final List<Long> userIds = new ArrayList<>();
	private final List<Long> roomIds = new ArrayList<>();

	DmImageFixture(UserRepository users, DmRoomRepository rooms, DmRoomMemberRepository members,
			DmMessageRepository messages, DmMediaRepository medias, MediaJobRepository jobs,
			UserBlockRepository blocks, Clock clock) {
		this.users = users;
		this.rooms = rooms;
		this.members = members;
		this.messages = messages;
		this.medias = medias;
		this.jobs = jobs;
		this.blocks = blocks;
		this.clock = clock;
	}

	User user(String nickname) {
		User user = users.save(User.create(nickname));
		userIds.add(user.getId());
		return user;
	}

	DmRoom direct(User a, User b) {
		DmRoom room = rooms.save(DmRoom.direct(a.getId(), b.getId(), a.getId()));
		roomIds.add(room.getId());
		members.save(DmRoomMember.join(room.getId(), a.getId(), 0, clock.instant()));
		members.save(DmRoomMember.join(room.getId(), b.getId(), 0, clock.instant()));
		return room;
	}

	DmRoom group(User creator, User... others) {
		DmRoom room = rooms.save(DmRoom.group("사진방", creator.getId()));
		roomIds.add(room.getId());
		members.save(DmRoomMember.join(room.getId(), creator.getId(), 0, clock.instant()));
		for (User other : others) {
			members.save(DmRoomMember.join(room.getId(), other.getId(), 0, clock.instant()));
		}
		return room;
	}

	DmMedia ready(DmRoom room, User uploader) {
		return ready(room, uploader, UUID.randomUUID().toString());
	}

	DmMedia ready(DmRoom room, User uploader, String clientMessageId) {
		String hex = UUID.randomUUID().toString().replace("-", "");
		DmMedia media = DmMedia.start(room.getId(), uploader.getId(), clientMessageId, "uploads/" + hex + ".jpg",
				"dm/" + hex + "/l.webp", "dm/" + hex + "/s.webp", 1000);
		media.markProcessing();
		media.markReady(1080, 720);
		return medias.save(media);
	}

	DmMedia failed(DmRoom room, User uploader) {
		String hex = UUID.randomUUID().toString().replace("-", "");
		DmMedia media = DmMedia.start(room.getId(), uploader.getId(), UUID.randomUUID().toString(),
				"uploads/" + hex + ".jpg", "dm/" + hex + "/l.webp", "dm/" + hex + "/s.webp", 1000);
		media.markProcessing();
		media.markFailed();
		return medias.save(media);
	}

	List<DmMessage> messagesOf(DmRoom room) {
		return messages.findAll().stream().filter(m -> room.getId().equals(m.getRoomId()))
				.sorted((x, y) -> Long.compare(x.getId(), y.getId())).toList();
	}

	List<MediaJob> jobsOf(DmMedia media) {
		return jobs.findAll().stream().filter(j -> j.getTargetType() == MediaTargetType.DM_MEDIA
				&& media.getId().equals(j.getTargetId())).toList();
	}

	DmMedia reload(DmMedia media) {
		return medias.findById(media.getId()).orElseThrow();
	}

	void cleanUp() {
		for (long roomId : roomIds) {
			List<DmMedia> roomMedia = medias.findAll().stream().filter(m -> m.getRoomId() == roomId).toList();
			List<Long> mediaIds = roomMedia.stream().map(DmMedia::getId).toList();
			jobs.deleteAll(jobs.findAll().stream().filter(j -> j.getTargetType() == MediaTargetType.DM_MEDIA
					&& mediaIds.contains(j.getTargetId())).toList());
			// 메시지가 사진을 가리키므로(FK가 있으면) 메시지·멤버 → 사진 → 방 순서로 지운다
			messages.deleteAll(messages.findAll().stream().filter(m -> m.getRoomId() == roomId).toList());
			medias.deleteAll(roomMedia);
			members.deleteAll(members.findAllByRoomId(roomId));
			rooms.deleteById(roomId);
		}
		blocks.deleteAll(blocks.findAll().stream()
				.filter(b -> userIds.contains(b.getBlockerId()) || userIds.contains(b.getBlockedId())).toList());
		userIds.forEach(users::deleteById);
	}
}
