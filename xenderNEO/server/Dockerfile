# Multi-stage build: Java 17 + Spring Boot -> minimal non-root JRE image
FROM eclipse-temurin:17-jdk-alpine AS build
WORKDIR /app
COPY mvnw pom.xml ./
COPY .mvn .mvn
RUN chmod +x mvnw && ./mvnw dependency:go-offline -B
COPY src src
RUN ./mvnw -DskipTests package -B

FROM eclipse-temurin:17-jre-alpine
RUN addgroup -S xenderneo && adduser -S xenderneo -G xenderneo
WORKDIR /app
COPY --from=build /app/target/*.jar app.jar
RUN chown xenderneo:xenderneo /app/app.jar
USER xenderneo

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD sh -c 'wget -qO- "http://127.0.0.1:${PORT:-${SERVER_PORT:-8080}}/api/health" | grep -q "\"status\":\"ok\""' || exit 1

ENTRYPOINT ["java", "-XX:+UseContainerSupport", "-XX:MaxRAMPercentage=75.0", "-jar", "/app/app.jar"]
