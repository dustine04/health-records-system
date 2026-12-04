# MCHMS dependency inventory

Source: supplied package.json and pubspec.yaml. All numeric package entries below retain the declared caret range. Installed/transitive versions require lockfiles. Presence of a package does not establish that its functionality is enabled. Dart SDK: ^3.8.1.

## Web runtime

| Package | Declared version | Purpose |
|---|---|---|
| `@supabase/supabase-js` | ^2.117.1 | Backend client |
| `@tailwindcss/vite` | ^4.3.3 | Tailwind Vite integration |
| `dexie` | ^4.4.7 | IndexedDB storage |
| `jspdf` | ^4.2.1 | PDF generation |
| `jspdf-autotable` | ^5.0.9 | PDF tables |
| `lucide-react` | ^1.48.0 | Icons |
| `react` | ^19.2.8 | UI framework |
| `react-dom` | ^19.2.8 | DOM rendering |
| `react-router-dom` | ^7.18.4 | Routing |
| `recharts` | ^3.10.1 | Charts |
| `tailwindcss` | ^4.3.3 | Styling |

## Web development

| Package | Declared version | Purpose |
|---|---|---|
| `@eslint/js` | ^10.0.1 | Lint rules |
| `@types/react` | ^19.2.18 | React types |
| `@types/react-dom` | ^19.2.7 | DOM types |
| `@vitejs/plugin-react` | ^6.1.1 | React build integration |
| `eslint` | ^10.10.0 | Linting |
| `eslint-plugin-react-hooks` | ^7.1.1 | Hooks linting |
| `eslint-plugin-react-refresh` | ^0.5.6 | Refresh linting |
| `globals` | ^17.12.0 | Global identifiers |
| `vite` | ^8.3.0 | Build tooling |
| `vite-plugin-pwa` | ^2.0.0 | PWA tooling |

## Mobile runtime

| Package | Declared version | Purpose |
|---|---|---|
| `flutter` | SDK | UI framework |
| `cupertino_icons` | ^1.0.8 | iOS-style icons |
| `supabase_flutter` | ^2.15.4 | Backend client |
| `shared_preferences` | ^2.5.3 | Local preferences |
| `intl` | ^0.20.2 | Localization and formatting |
| `pdf` | ^3.11.3 | PDF generation |
| `printing` | ^5.14.3 | Printing and PDF output |
| `sqflite` | ^2.4.2 | SQLite storage |
| `path` | ^1.9.1 | Path handling |
| `cryptography` | ^2.9.0 | Cryptographic primitives |
| `sqflite_common_ffi` | ^2.3.6 | SQLite FFI support |
| `flutter_secure_storage` | ^10.3.4 | Secure storage |
| `connectivity_plus` | ^7.3.2 | Connectivity status |

## Mobile development

| Package | Declared version | Purpose |
|---|---|---|
| `flutter_test` | SDK | Testing |
| `flutter_lints` | ^5.0.0 | Lint rules |

## External services

PostgreSQL / Supabase, Supabase Edge Functions, Semaphore SMS, Brevo email, PawnHoster hosting. Service/runtime versions not supplied.

## Reproducibility

Retain package-lock.json and pubspec.lock. Run `npm ls --all` and `flutter pub deps` in the respective projects for resolved dependency inventories.
