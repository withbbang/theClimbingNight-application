package com.theclimbingnight.auth.websession.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record WebSessionCreateRequest(@NotBlank @Size(max = 32) String code) {
}
