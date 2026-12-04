# Maternal and Child Health Management System (MCHMS)

MCHMS is a thesis-developed health records management system for the City Health Office of Ormoc City, Philippines. It supports maternal and child health monitoring, household registration and consolidated health reporting through a React web application and a Flutter mobile application connected to Supabase.

- Web repository: https://github.com/dustine04/health-records-system
- Production website: https://www.mchms.site
- Web package version: 0.0.0 (manifest value)
- Mobile version: 1.0.0+1

## Features and roles

| Role | Responsibilities |
|---|---|
| CHO Administrator | Geographic and staff management, citywide reporting and oversight |
| IT Administrator | Account management, audit logs and authorized data exports |
| Nurse | District monitoring, consolidated report review and forwarding |
| Midwife | Worker assignments, maternal monitoring, review and consolidation of monthly reports |
| BNS | Household and child registration, nutrition, immunization and child monitoring reports |
| BHW | Household registration, maternal monitoring and monthly reports |

Reports flow from BNS/BHW to the midwife, then to the nurse and CHO. The system includes PDF reporting, selected offline workflows, SMS notifications through Semaphore and email OTP recovery through Brevo. Offline coverage varies by module and platform; test before field use.

## Technology and prerequisites

Web: React, Vite, Tailwind CSS, Supabase JS, Dexie, Recharts, jsPDF and PWA tooling. Mobile: Flutter, Dart, Supabase Flutter, SQLite and local storage packages. Backend: PostgreSQL and Supabase Edge Functions. See DEPENDENCIES.md for declared versions.

Install Git, Node.js (22.12+ or a compatible newer LTS), npm, Flutter with Dart >=3.8.1 <4.0.0, Android SDK and a compatible JDK/Gradle toolchain. Use `flutter doctor -v` to identify missing tools. Confirm Node and Android requirements against the actual lockfiles and build configuration.

## Web setup

```bash
git clone https://github.com/dustine04/health-records-system.git
cd health-records-system
npm ci
npm run dev
```

Use `npm install` if no package-lock.json exists; retain the resulting lockfile. Run `npm run lint` to check code. Open the local URL printed by Vite.

### Configuration

Inspect the existing Supabase client initialization (commonly `src/lib/supabase.js`). The supplied `.env.example` proposes `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Copy it to `.env.local` and configure the client to read those names via `import.meta.env` if it does not already do so. Use only the project URL and publishable/anon key in browser code. Vite variables are public in the compiled bundle.

## Backend setup

1. Obtain the authorized Supabase project or create an isolated staging project.
2. Obtain the actual schema/migrations, database functions, grants, RLS policies, triggers and scheduled jobs from the maintainer. An ERD is not a restorable schema.
3. Review and apply migrations in staging, then configure authorized test accounts and verify role and district restrictions. Never import live patient data into an unsecured development environment.
4. Obtain the Edge Function source and deploy each required function using the Supabase CLI (`supabase functions deploy <function-name> --project-ref <project-ref>`). Configure secrets in the Supabase dashboard or CLI; verify actual variable names against the function code.
5. Configure Semaphore sender BHWCARE (subject to account approval) and Brevo verified sender. Check SMS, OTP expiry, rate limits and scheduled jobs using test recipients.

Suggested server-only secret names to verify: SEMAPHORE_API_KEY, SEMAPHORE_SENDER_NAME, BREVO_API_KEY, BREVO_SENDER_EMAIL, RESET_OTP_SECRET, RESET_WEB_ORIGIN. Never place secret keys in Vite variables or Flutter builds.

## Web deployment

```bash
npm run build
npm run preview
```

After staging checks, back up the existing PawnHoster deployment and upload the contents of `dist/` to the configured document root. Configure SPA fallback to index.html for client routes, HTTPS and correct domain settings. Preserve existing server configuration. Verify direct route refresh, login, role restrictions, reports, notifications and PWA update/offline behavior. Roll back to the previous build if acceptance tests fail.

## Mobile setup and release

The supplied GitHub link identifies the web repository; obtain the Flutter project separately unless the maintainer confirms it is included there. From the Flutter project root:

```bash
flutter doctor -v
flutter pub get
flutter analyze
flutter run
flutter build apk --release
```

Configure the Supabase URL and publishable key in the existing initialization in `lib/main.dart` or its configuration module. Verify the Android SDK, AGP, Gradle, Kotlin and NDK settings against the current project and dependency requirements. Preserve `pubspec.lock` and the declared assets, including the MCH logo and Noto Sans fonts. Keep signing credentials outside Git. The usual APK output is `build/app/outputs/flutter-apk/app-release.apk`.

## Security, backup and maintenance

Enforce authorization on the backend, not just in UI routes. Review custom login/session handling, password hashing, RLS and grants before production turnover. Protect local health records, test offline queue synchronization and avoid clearing pending data. Restrict exports, encrypt backups, test restoration in isolation and rotate credentials when ownership changes. Follow the CHO-approved privacy and retention policies. See the operational manuals for detailed procedures.

## Turnover and verification

Provide web and mobile source, lockfiles, schema/migrations, Edge Functions, deployment configuration, signed release APK, ERD and operational manuals. Record the release commit with `git rev-parse HEAD`. Confirm a clean build and test all six roles, report workflow, offline sync, SMS/OTP and backup restoration. Repository contents, current deployment and test results have not been independently verified in this documentation.

Access and redistribution are subject to the project owner's and CHO's authorization; no open-source license is assumed.
