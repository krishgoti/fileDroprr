package com.xenderneo;

import com.xenderneo.config.AppProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
@EnableConfigurationProperties(AppProperties.class)
public class XenderNeoApplication {
    public static void main(String[] args) {
        SpringApplication.run(XenderNeoApplication.class, args);
    }
}
