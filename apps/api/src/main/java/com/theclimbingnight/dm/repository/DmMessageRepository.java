package com.theclimbingnight.dm.repository;

import com.theclimbingnight.dm.entity.DmMessage;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DmMessageRepository extends JpaRepository<DmMessage, Long> {

	Optional<DmMessage> findBySenderIdAndClientMessageId(long senderId, String clientMessageId);
}
