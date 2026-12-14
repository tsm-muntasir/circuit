# Database Design

PostgreSQL with Prisma. The schema below is the Phase 1 design. It becomes `apps/api/prisma/schema.prisma` in Phase 2.

> **Validation status.** I could not run `prisma validate` in the planning sandbox (the npm registry was blocked), so this schema has been reviewed by hand for relation symmetry and field types but is **not machine-validated**. Phase 2 starts with `prisma validate` and `prisma migrate dev`. Prisma's datasource configuration differs between major versions, so the `datasource` block is adjusted to the version pinned in Phase 2.

## 1. Design decisions

| Decision | Reason |
|---|---|
| UUID primary keys | Safe to expose in URLs, no enumeration |
| Circuit documents as `Json` (JSONB) | Read and written whole. The schema is owned by the app and carries `schemaVersion` |
| `Project.draft` + `draftRevision` | Autosave target. The client sends the revision it last saw, and the server rejects stale writes (HTTP 409), so an old tab cannot overwrite newer work |
| `CircuitVersion` immutable, `number` per project | History. Restoring creates a new version that copies an old one |
| Soft delete on `Project` and `User` (`deletedAt`) | Trash and undo, plus account deletion grace. A scheduled job purges after 30 days |
| Refresh tokens stored as SHA-256 hash with `familyId` | A database leak does not expose tokens. Reuse detection revokes the family |
| Lessons and problems **not** in the database | They live in `packages/content`, reviewed by pull request. Only progress, attempts, and notes are stored, keyed by slug or id |
| `SimulationRun.engineVersion` | Saved results stay traceable to the solver build that produced them |
| `Folder` name uniqueness | PostgreSQL treats `NULL` parent ids as distinct in unique indexes, so uniqueness of `(ownerId, parentId, name)` is enforced in the service layer, not as a DB constraint |
| `email` stored lower-cased | Normalised in the service layer, keeps a plain unique index |

## 2. ER diagram

```mermaid
erDiagram
    User ||--o{ RefreshToken : has
    User ||--o{ PasswordResetToken : requests
    User ||--o{ Folder : owns
    User ||--o{ Project : owns
    User ||--o{ CircuitVersion : creates
    User ||--o{ SimulationRun : runs
    User ||--o{ Note : writes
    User ||--o{ FavoriteComponent : stars
    User ||--o{ FavoriteTool : stars
    User ||--o{ RecentTool : uses
    User ||--o{ LessonProgress : tracks
    User ||--o{ PracticeSession : starts
    User ||--o{ PracticeAttempt : submits
    User ||--o{ AuditLog : triggers
    Folder ||--o{ Folder : contains
    Folder ||--o{ Project : groups
    Project ||--o{ CircuitVersion : versions
    Project ||--o{ SimulationRun : simulations
    Project ||--o{ Note : notes
    CircuitVersion ||--o{ SimulationRun : analysed_in
    PracticeSession ||--o{ PracticeAttempt : contains

    User {
        uuid id PK
        string email UK
        string passwordHash
        string displayName
        enum role
        enum theme
        enum symbolStandard
        datetime deletedAt
    }
    Project {
        uuid id PK
        uuid ownerId FK
        uuid folderId FK
        string name
        json draft
        int draftRevision
        int schemaVersion
        bool isFavorite
        datetime deletedAt
    }
    CircuitVersion {
        uuid id PK
        uuid projectId FK
        int number
        enum kind
        json document
        int schemaVersion
    }
    SimulationRun {
        uuid id PK
        uuid projectId FK
        uuid versionId FK
        enum kind
        enum status
        json config
        json result
        json diagnostics
        string engineVersion
        int durationMs
    }
    RefreshToken {
        uuid id PK
        uuid userId FK
        uuid familyId
        string tokenHash UK
        datetime expiresAt
        datetime revokedAt
    }
    LessonProgress {
        uuid userId PK
        string lessonSlug PK
        enum status
        int lastStepIndex
    }
    PracticeAttempt {
        uuid id PK
        uuid userId FK
        uuid sessionId FK
        string problemId
        int variantSeed
        bool isCorrect
        float score
    }
```

Entities omitted from the diagram body for space (all appear in the schema): `PasswordResetToken`, `Folder`, `Note`, `FavoriteComponent`, `FavoriteTool`, `RecentTool`, `PracticeSession`, `AuditLog`.

## 3. Prisma schema

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum UserRole {
  STUDENT
  INSTRUCTOR
  ADMIN
}

enum ThemePreference {
  SYSTEM
  LIGHT
  DARK
}

enum SymbolStandard {
  ANSI
  IEC
}

enum VersionKind {
  MANUAL
  AUTO
  RESTORE
}

enum AnalysisKind {
  DC_OP
  AC_SINGLE
  AC_SWEEP
  TRANSIENT
  THEOREM
  METHOD
}

enum RunStatus {
  COMPLETED
  FAILED
}

enum LessonStatus {
  NOT_STARTED
  IN_PROGRESS
  COMPLETED
}

model User {
  id              String          @id @default(uuid()) @db.Uuid
  email           String          @unique // stored lower-cased by the service layer
  emailVerifiedAt DateTime?
  passwordHash    String // argon2id
  displayName     String
  role            UserRole        @default(STUDENT)
  institution     String?
  theme           ThemePreference @default(SYSTEM)
  symbolStandard  SymbolStandard  @default(ANSI)
  createdAt       DateTime        @default(now())
  updatedAt       DateTime        @updatedAt
  lastLoginAt     DateTime?
  deletedAt       DateTime?

  refreshTokens      RefreshToken[]
  passwordResets     PasswordResetToken[]
  folders            Folder[]
  projects           Project[]
  versions           CircuitVersion[]
  simulationRuns     SimulationRun[]
  notes              Note[]
  favoriteComponents FavoriteComponent[]
  favoriteTools      FavoriteTool[]
  recentTools        RecentTool[]
  lessonProgress     LessonProgress[]
  practiceSessions   PracticeSession[]
  practiceAttempts   PracticeAttempt[]
  auditLogs          AuditLog[]
}

model RefreshToken {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @db.Uuid
  familyId  String    @db.Uuid // all tokens descended from one login; revoked together on reuse detection
  tokenHash String    @unique // SHA-256 of the opaque token; the raw token is never stored
  expiresAt DateTime
  revokedAt DateTime?
  createdAt DateTime  @default(now())
  userAgent String?
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([familyId])
}

model PasswordResetToken {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @db.Uuid
  tokenHash String    @unique
  expiresAt DateTime
  usedAt    DateTime?
  createdAt DateTime  @default(now())
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
}

model Folder {
  id        String    @id @default(uuid()) @db.Uuid
  ownerId   String    @db.Uuid
  parentId  String?   @db.Uuid
  name      String
  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt
  owner     User      @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  parent    Folder?   @relation("FolderTree", fields: [parentId], references: [id], onDelete: Cascade)
  children  Folder[]  @relation("FolderTree")
  projects  Project[]

  @@index([ownerId, parentId])
}

model Project {
  id            String           @id @default(uuid()) @db.Uuid
  ownerId       String           @db.Uuid
  folderId      String?          @db.Uuid
  name          String
  description   String?
  isFavorite    Boolean          @default(false)
  draft         Json // current working SchematicDocument (autosave target)
  draftRevision Int              @default(1) // optimistic-concurrency counter
  schemaVersion Int // SchematicDocument schema version of `draft`
  createdAt     DateTime         @default(now())
  updatedAt     DateTime         @updatedAt
  deletedAt     DateTime? // soft delete (trash)
  owner         User             @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  folder        Folder?          @relation(fields: [folderId], references: [id], onDelete: SetNull)
  versions      CircuitVersion[]
  runs          SimulationRun[]
  notes         Note[]

  @@index([ownerId, updatedAt])
  @@index([ownerId, folderId])
}

model CircuitVersion {
  id            String          @id @default(uuid()) @db.Uuid
  projectId     String          @db.Uuid
  number        Int // 1, 2, 3 ... per project
  label         String?
  kind          VersionKind     @default(MANUAL)
  document      Json
  schemaVersion Int
  createdById   String          @db.Uuid
  createdAt     DateTime        @default(now())
  project       Project         @relation(fields: [projectId], references: [id], onDelete: Cascade)
  createdBy     User            @relation(fields: [createdById], references: [id], onDelete: Cascade)
  runs          SimulationRun[]

  @@unique([projectId, number])
}

model SimulationRun {
  id            String          @id @default(uuid()) @db.Uuid
  projectId     String          @db.Uuid
  versionId     String?         @db.Uuid
  userId        String          @db.Uuid
  kind          AnalysisKind
  status        RunStatus
  config        Json // analysis request (method, ports, frequency, time step, ...)
  result        Json? // numeric results plus solution trace
  diagnostics   Json? // structured errors and warnings
  engineVersion String // so results can be traced to the exact solver build
  durationMs    Int
  createdAt     DateTime        @default(now())
  project       Project         @relation(fields: [projectId], references: [id], onDelete: Cascade)
  version       CircuitVersion? @relation(fields: [versionId], references: [id], onDelete: SetNull)
  user          User            @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([projectId, createdAt])
  @@index([userId, createdAt])
}

model Note {
  id         String   @id @default(uuid()) @db.Uuid
  userId     String   @db.Uuid
  projectId  String?  @db.Uuid
  lessonSlug String?
  title      String
  body       String
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
  user       User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  project    Project? @relation(fields: [projectId], references: [id], onDelete: SetNull)

  @@index([userId, updatedAt])
}

model FavoriteComponent {
  userId        String   @db.Uuid
  componentType String // e.g. "resistor", "opamp_ideal"
  createdAt     DateTime @default(now())
  user          User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, componentType])
}

model FavoriteTool {
  userId    String   @db.Uuid
  toolId    String // e.g. "calc.ohms-law", "theorem.thevenin"
  createdAt DateTime @default(now())
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, toolId])
}

model RecentTool {
  userId     String   @db.Uuid
  toolId     String
  useCount   Int      @default(1)
  lastUsedAt DateTime @default(now())
  user       User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, toolId])
  @@index([userId, lastUsedAt])
}

model LessonProgress {
  userId        String       @db.Uuid
  lessonSlug    String // lesson content lives in packages/content, not in the database
  status        LessonStatus @default(NOT_STARTED)
  lastStepIndex Int          @default(0)
  completedAt   DateTime?
  updatedAt     DateTime     @updatedAt
  user          User         @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, lessonSlug])
}

model PracticeSession {
  id         String            @id @default(uuid()) @db.Uuid
  userId     String            @db.Uuid
  topic      String
  startedAt  DateTime          @default(now())
  finishedAt DateTime?
  score      Float?
  maxScore   Float?
  user       User              @relation(fields: [userId], references: [id], onDelete: Cascade)
  attempts   PracticeAttempt[]

  @@index([userId, startedAt])
}

model PracticeAttempt {
  id          String           @id @default(uuid()) @db.Uuid
  userId      String           @db.Uuid
  sessionId   String?          @db.Uuid
  problemId   String // problem definition lives in packages/content
  variantSeed Int // parametrised problems regenerate deterministically from the seed
  answer      Json
  isCorrect   Boolean
  score       Float
  createdAt   DateTime         @default(now())
  user        User             @relation(fields: [userId], references: [id], onDelete: Cascade)
  session     PracticeSession? @relation(fields: [sessionId], references: [id], onDelete: SetNull)

  @@index([userId, createdAt])
}

model AuditLog {
  id        String   @id @default(uuid()) @db.Uuid
  userId    String?  @db.Uuid
  action    String // "auth.login", "auth.password_reset", "project.delete", ...
  ip        String?
  meta      Json?
  createdAt DateTime @default(now())
  user      User?    @relation(fields: [userId], references: [id], onDelete: SetNull)

  @@index([userId, createdAt])
  @@index([action, createdAt])
}
```

## 4. Indexing and queries that matter

| Query | Index |
|---|---|
| Recent projects for the dashboard and "My Projects" | `Project(ownerId, updatedAt)` |
| Projects in a folder | `Project(ownerId, folderId)` |
| Saved simulations on the dashboard | `SimulationRun(userId, createdAt)` |
| Run history inside a project | `SimulationRun(projectId, createdAt)` |
| Recently used calculators | `RecentTool(userId, lastUsedAt)` |
| Token lookup on refresh | `RefreshToken(tokenHash)` unique |
| Version list | `CircuitVersion(projectId, number)` unique |

Project search by name uses `ILIKE` on the owner's projects at first. A `pg_trgm` index is added if measurement shows it is needed.

## 5. Retention and limits

| Data | Rule |
|---|---|
| Auto versions | Keep the latest 50 per project, plus all manual versions |
| Simulation runs | Latest 200 per project. Users can pin runs to keep them (a `pinned` flag is added if this proves needed) |
| Soft-deleted projects | Purged after 30 days |
| Expired or revoked refresh tokens | Purged nightly |
| Audit logs | Kept 12 months |
| Per-user quotas | 500 projects, 2 MB per document, enforced in the service layer |

## 6. Migration policy

- Prisma migrations are committed. `migrate deploy` is a separate release step.
- Destructive changes follow expand, migrate, contract across two releases.
- Document `schemaVersion` migrations are code (`packages/schemas/src/migrations`). They are pure and have fixtures from every past version. On load, an old document is migrated in memory and re-saved as the new version at the next autosave. The old version stays in history.
- A backup (`pg_dump`) is taken before every production migration.
