package com.theclimbingnight.roster.dto;

import jakarta.validation.constraints.Size;

public record RosterMemberUpdateRequest(@Size(max = 200) String note) {
}
