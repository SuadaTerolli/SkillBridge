# SkillBridge

SkillBridge is a full-stack app for connecting businesses with students and freelancers.

## Project Structure

- `frontend/` - Expo / React Native app
- `SkillBridgeBackend/` - Spring Boot backend API

## Frontend

```bash
cd frontend
npm install
npm run start
```

Copy `frontend/.env.example` to `frontend/.env` and fill in the required Supabase and Google Maps values before running the app locally.

## Backend

```bash
cd SkillBridgeBackend
./mvnw spring-boot:run
```

On Windows PowerShell:

```powershell
cd SkillBridgeBackend
.\mvnw.cmd spring-boot:run
```

Copy `SkillBridgeBackend/.env.example` to `SkillBridgeBackend/.env` and fill in the required database, Supabase, OpenAI, Google Maps, PayPal, email, and app security values before running the API locally.

## Notes

Real `.env` files, dependencies, and build output are intentionally ignored by Git.
