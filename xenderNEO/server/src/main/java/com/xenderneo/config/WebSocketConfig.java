package com.xenderneo.config;

import com.xenderneo.ws.SignalingWebSocketHandler;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.web.socket.server.standard.ServletServerContainerFactoryBean;

import java.util.Map;

@Configuration
@EnableWebSocket
public class WebSocketConfig implements WebSocketConfigurer {
    private final SignalingWebSocketHandler handler;
    private final OriginPolicy originPolicy;
    private final ClientIpResolver ipResolver;
    private final AppProperties props;

    public WebSocketConfig(SignalingWebSocketHandler handler, OriginPolicy originPolicy,
                           ClientIpResolver ipResolver, AppProperties props) {
        this.handler = handler;
        this.originPolicy = originPolicy;
        this.ipResolver = ipResolver;
        this.props = props;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, "/ws/signaling")
                .addInterceptors(new HandshakeInterceptor() {
                    @Override
                    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                                   WebSocketHandler wsHandler, Map<String, Object> attributes) {
                        if (!originPolicy.isAllowed(request.getHeaders().getOrigin())) {
                            response.setStatusCode(HttpStatus.FORBIDDEN);
                            return false;
                        }
                        String clientIp = "unknown";
                        if (request instanceof ServletServerHttpRequest servletReq) {
                            clientIp = ipResolver.resolve(servletReq.getServletRequest());
                        }
                        if (!handler.tryAcquireIpSlot(clientIp)) {
                            response.setStatusCode(HttpStatus.TOO_MANY_REQUESTS);
                            return false;
                        }
                        attributes.put("clientIp", clientIp);
                        return true;
                    }

                    @Override
                    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                               WebSocketHandler wsHandler, Exception exception) {
                        // Release reserved slot if handshake failed after beforeHandshake returned true
                        if (exception != null && request instanceof ServletServerHttpRequest servletReq) {
                            handler.releaseIpSlot(ipResolver.resolve(servletReq.getServletRequest()));
                        }
                    }
                })
                .setAllowedOriginPatterns("*");
    }

    @Bean
    public ServletServerContainerFactoryBean createWebSocketContainer() {
        ServletServerContainerFactoryBean container = new ServletServerContainerFactoryBean();
        container.setMaxTextMessageBufferSize(props.maxWsMessageBytes());
        container.setMaxBinaryMessageBufferSize(props.maxWsMessageBytes());
        return container;
    }
}
