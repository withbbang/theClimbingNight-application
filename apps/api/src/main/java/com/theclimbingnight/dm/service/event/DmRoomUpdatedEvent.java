package com.theclimbingnight.dm.service.event;

import java.util.Set;

public record DmRoomUpdatedEvent(long roomId, Set<Long> alsoNotifyUserIds) {
}
