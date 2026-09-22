# media Specification

## Purpose
定義媒體庫功能的需求，包括媒體檔案列表瀏覽、刪除，以及可設定的上傳儲存後端（storage backend）。
## Requirements
### Requirement: Media Library List
The system SHALL provide an authorized, paginated media library with upload, search, type filtering, reusable item details, and actions operable without hover.

#### Scenario: View all uploads
- **WHEN** an authorized admin opens the media library
- **THEN** a bounded page of uploads and the total result count SHALL be displayed

#### Scenario: Filter by type
- **WHEN** the admin selects a supported media type
- **THEN** the server SHALL return only matching uploads and preserve the filter in the URL

#### Scenario: Search by name
- **WHEN** the admin searches by original filename
- **THEN** the server SHALL return bounded matching results

#### Scenario: Upload from media library
- **WHEN** an authorized admin uploads a valid file from the media library
- **THEN** the new media item SHALL become available for inspection and reuse

### Requirement: Media Deletion
The system SHALL require an impact-aware confirmation before deleting media and SHALL prevent unsafe deletion of referenced files.

#### Scenario: Delete unreferenced file
- **WHEN** an authorized admin confirms deletion of an unreferenced media item
- **THEN** the file and active media record SHALL be removed according to the configured storage policy
- **AND** the UI SHALL provide a clear result

#### Scenario: Confirm deletion
- **WHEN** an admin initiates media deletion
- **THEN** the confirmation SHALL name the file and summarize known references

#### Scenario: Referenced media cannot be deleted silently
- **WHEN** a media item is referenced by a structured post or site-setting field
- **THEN** the system SHALL block deletion or require an explicit supported replacement workflow

### Requirement: Configurable Upload Storage Backend
The system SHALL support switching the upload storage backend via environment configuration, without changing the upload/read API contracts.

#### Scenario: Use local storage in development
- **GIVEN** `STORAGE_PROVIDER=local`
- **WHEN** an admin uploads an image
- **THEN** the file SHALL be persisted to local disk storage
- **AND** the image SHALL be readable via `/api/files/<id>`

#### Scenario: Use S3-compatible storage in production
- **GIVEN** `STORAGE_PROVIDER` is `s3` or `r2`
- **WHEN** an admin uploads an image
- **THEN** the file SHALL be persisted to the configured bucket
- **AND** the image SHALL be readable via `/api/files/<id>`

#### Scenario: Use Google Cloud Storage in production
- **GIVEN** `STORAGE_PROVIDER=gcs`
- **WHEN** an admin uploads an image
- **THEN** the file SHALL be persisted to the configured GCS bucket
- **AND** the image SHALL be readable via `/api/files/<id>`

