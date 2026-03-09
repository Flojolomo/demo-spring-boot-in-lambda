package com.demo.controller;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api")
public class DemoController {

    @GetMapping("/health")
    public Map<String, String> health() {
        return Map.of("status", "healthy", "service", "spring-boot-lambda-demo");
    }

    @GetMapping("/hello")
    public Map<String, String> hello() {
        return Map.of("message", "Hello from Spring Boot on AWS Lambda!");
    }
}

@RestController
class RootController {
    
    @GetMapping("/")
    public Map<String, String> root() {
        return Map.of(
            "message", "Spring Boot Demo API",
            "endpoints", "/api/health, /api/hello"
        );
    }
}
