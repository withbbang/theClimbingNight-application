package com.theclimbingnight.auth.websession;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

@ConfigurationProperties("app.admin-web")
public record AdminWebProperties(
		@DefaultValue("true") boolean cookieSecure,
		@DefaultValue List<String> extraAllowedOrigins) {
}
