package com.theclimbingnight.dm.dto;

import jakarta.validation.constraints.NotNull;

public record DmDirectOpenRequest(@NotNull Long userId) {
}
