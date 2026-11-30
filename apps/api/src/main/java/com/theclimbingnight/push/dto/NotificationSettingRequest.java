package com.theclimbingnight.push.dto;

import jakarta.validation.constraints.NotNull;

/** dm은 선택값이다. 없으면(옛 앱) 지금 값을 유지하고, 설정 행이 없으면 켠다. */
public record NotificationSettingRequest(@NotNull Boolean newMeetup, @NotNull Boolean newNotice, Boolean dm) {
}
