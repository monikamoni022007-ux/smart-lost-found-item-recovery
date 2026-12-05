# TraceGrid AI — Java Spring Boot + MySQL Edition

Smart Lost and Found Matching System Using Artificial Intelligence, engineered with **Java 17**, **Spring Boot 3.3**, **Spring MVC**, **Spring Data JPA**, **Spring Security**, **MySQL 8**, and a **Bootstrap 5 / HTML / CSS / JavaScript** frontend.

## Project Folder Structure

```text
├── pom.xml
├── src/main/
│   ├── java/com/tracegrid/
│   │   ├── TraceGridApplication.java
│   │   ├── config/
│   │   │   ├── DataSeeder.java
│   │   │   ├── SecurityConfig.java
│   │   │   └── TokenAuthFilter.java
│   │   ├── controller/
│   │   │   ├── AdminAnalyticsController.java
│   │   │   ├── AuthController.java
│   │   │   ├── MatchController.java
│   │   │   ├── NotificationController.java
│   │   │   └── ReportController.java
│   │   ├── dto/
│   │   │   ├── AnalyticsDtos.java
│   │   │   ├── AuthDtos.java
│   │   │   ├── MatchDtos.java
│   │   │   └── ReportDtos.java
│   │   ├── entity/
│   │   │   ├── ActivityLog.java
│   │   │   ├── ItemReport.java
│   │   │   ├── Notification.java
│   │   │   ├── SmartMatch.java
│   │   │   ├── User.java
│   │   │   └── UserSession.java
│   │   ├── repository/
│   │   │   ├── ActivityLogRepository.java
│   │   │   ├── ItemReportRepository.java
│   │   │   ├── NotificationRepository.java
│   │   │   ├── SmartMatchRepository.java
│   │   │   ├── UserRepository.java
│   │   │   └── UserSessionRepository.java
│   │   └── service/
│   │       ├── AdminService.java
│   │       ├── AiMatchingService.java
│   │       ├── AuthService.java
│   │       ├── FileStorageService.java
│   │       └── ReportService.java
│   └── resources/
│       ├── application.properties
│       ├── schema.sql
│       └── static/
│           ├── index.html
│           ├── styles.css
│           └── app.js
```

## Prerequisites

1. **Java Development Kit (JDK) 17+** (`java -version`)
2. **Apache Maven 3.9+** (`mvn -version`)
3. **MySQL Server 8.0+** running locally on port `3306`

## Database Setup

1. Start MySQL and run the schema script (or let Spring Boot auto-create the database via `createDatabaseIfNotExist=true`):
   ```bash
   mysql -u root -p < src/main/resources/schema.sql
   ```
2. Update MySQL credentials in `src/main/resources/application.properties`:
   ```properties
   spring.datasource.username=root
   spring.datasource.password=YOUR_MYSQL_PASSWORD
   ```
3. *(Optional)* To enable Gemini AI semantic enrichment alongside the built-in Java multi-factor NLP matching algorithm, export `GEMINI_API_KEY`:
   ```bash
   export GEMINI_API_KEY="your-api-key"
   ```

## Running the Application

1. Build and run with Maven:
   ```bash
   mvn clean spring-boot:run
   ```
2. Open your browser at:
   ```text
   http://localhost:8080
   ```

## Pre-Seeded Demo Accounts

- **Standard User**: `maya.lin@campus.edu` / `UserDemo2026!`
- **Admin Officer**: `admin.vance@campus.edu` / `AdminDemo2026!`

Demo records are tagged with `isDemo = true` and can be filtered or cleared/restored from the **Admin Dashboard**.
