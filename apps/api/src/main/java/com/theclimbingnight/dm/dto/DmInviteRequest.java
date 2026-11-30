package com.theclimbingnight.dm.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

public record DmInviteRequest(@NotNull @Size(min = 1, max = 500) List<@NotNull Long> userIds) {
}
