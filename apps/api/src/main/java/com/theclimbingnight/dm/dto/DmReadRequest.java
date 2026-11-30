package com.theclimbingnight.dm.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

public record DmReadRequest(@NotNull @Positive Long lastReadMessageId) {
}
