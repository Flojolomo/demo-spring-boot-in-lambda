FROM public.ecr.aws/docker/library/maven:3.9-eclipse-temurin-17 AS build
WORKDIR /app
COPY lambda/pom.xml .
RUN mvn dependency:go-offline -Pecs
COPY lambda/src ./src
RUN mvn clean package -Pecs -DskipTests

FROM public.ecr.aws/docker/library/eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /app/target/spring-boot-lambda-demo-1.0.0.jar app.jar
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
