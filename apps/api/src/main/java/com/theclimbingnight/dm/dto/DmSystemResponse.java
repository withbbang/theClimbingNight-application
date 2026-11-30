package com.theclimbingnight.dm.dto;

import java.util.List;

public record DmSystemResponse(String kind, DmSenderResponse actor, List<DmSenderResponse> targets, String title) {
}
