package com.theclimbingnight.dm.dto;

import jakarta.validation.constraints.NotNull;

public record DmRoomSettingsRequest(@NotNull Boolean muted) {
}
