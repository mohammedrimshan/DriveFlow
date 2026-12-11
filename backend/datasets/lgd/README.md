
# Local Government Directory (LGD) Dataset

## Overview

This directory contains the dataset preparation infrastructure
for geographical master data used by DriveFlow.

The current implementation supports preparing and importing
the verified geographical hierarchy of Kerala, India.

## Data Sources

Primary source:

Ministry of Panchayati Raj, Government of India.

- Official LGD website: https://lgdirectory.gov.in/
- Open Government Data catalogue:
  https://data.gov.in/catalog/local-government-directory-lgd

The implementation uses parent-level CSV datasets, a village
category Excel report and optional LGD API data for verification
and future reconciliation.

## Directory Structure

```text
datasets/lgd/
├── README.md
├── raw/
│   ├── .gitignore
│   ├── states.csv
│   ├── districts.csv
│   ├── sub-districts.csv
│   ├── village-categories.xlsx
│   ├── village-categories-resaved.xlsx
│   └── 32/
│       ├── villages.json
│       └── local-bodies.json
└── processed/
    ├── .gitignore
    └── 32.json
```

Raw and processed dataset files are excluded from Git.

Only documentation and directory placeholder `.gitignore` files
are maintained in version control.

## Required Input Files

The current dataset preparation process requires the following
files inside `datasets/lgd/raw/`.

| File | Purpose |
|------|---------|
| states.csv | State and Union Territory hierarchy |
| districts.csv | District hierarchy |
| sub-districts.csv | Sub-district hierarchy |
| village-categories-resaved.xlsx | Rural and urban locality classification |

The original `village-categories.xlsx` file is retained for reference.

The resaved workbook is used because the original workbook
encountered a streaming parser compatibility issue during
development.

Optional API datasets:

- `32/villages.json`
- `32/local-bodies.json`

These optional datasets are retained for verification and future
reconciliation. They are not required by the current preparation
command.

## Excel Report Format

The village category parser expects the worksheet:

```text
allVillagesofIndiaCategory
```

Worksheet layout:

- Row 1: Report title.
- Row 2: Column headers.
- Row 3 onwards: Dataset records.

The parser validates required fields and geographical codes,
removes identical duplicate locality records and rejects
conflicting duplicate records.

## Dataset Preparation Pipeline

```text
Raw parent CSV datasets
          +
Village category Excel report
          |
          v
Dataset parsing
          |
          v
Geographical hierarchy validation
          |
          v
Locality classification
          |
          v
Location normalization
          |
          v
Processed dataset validation
          |
          v
processed/{stateCode}.json
          |
          v
Transactional database seeding
```

## Locality Classification

The village category report determines how locality records are
represented in the application.

| LGD Category | Application Location Type |
|--------------|---------------------------|
| RURAL | VILLAGE |
| URBAN | TOWN |
| BOTH | VILLAGE and TOWN |
| UNMAPPED | Unresolved; state preparation fails |

A locality classified as BOTH is represented by two records with
the same LGD code but different location types.

The application uses TOWN as its urban locality category.
This does not establish that every urban locality is officially
classified as a statutory town or census town.

Unmapped localities are not assigned an assumed classification.

## Prepare Kerala Dataset

Kerala LGD state code:

```text
32
```

From the backend directory:

```bash
pnpm prepare:lgd 32
```

The command:

1. Parses the parent CSV datasets.
2. Validates the parent geographical hierarchy.
3. Parses the village category Excel report.
4. Extracts records belonging to Kerala.
5. Validates locality codes, names and parent relationships.
6. Classifies rural and urban localities.
7. Normalizes location records.
8. Validates the normalized dataset.
9. Generates the processed JSON file.

Output:

```text
datasets/lgd/processed/32.json
```

The generated dataset includes state metadata, generation
timestamp, statistics and normalized location records.

A temporary file is used during output generation before the
completed dataset is moved to its final path.

## Verified Kerala Dataset

Verification date: 2026-12-11.

### Source Locality Classification

| Category | Unique Localities |
|----------|------------------:|
| Rural only | 1335 |
| Urban only | 227 |
| Both | 104 |
| Unmapped | 0 |
| Total | 1666 |

### Normalized Location Records

| Location Type | Records |
|---------------|--------:|
| State | 1 |
| District | 14 |
| Sub-district | 78 |
| Village | 1439 |
| Town | 331 |
| Total | 1863 |

The difference between the source locality count and the normalized
locality count is intentional because BOTH records are represented
as both VILLAGE and TOWN.

## Database Import

### Prerequisites

- MongoDB replica set.
- Configured backend environment variables.
- Development dependencies installed.
- Country records seeded.
- Valid processed LGD dataset.

### Seed Countries

```bash
pnpm seed:countries
```

### Seed Kerala Locations

```bash
pnpm seed:locations 32
```

Locations are imported into the `locations` collection.

The seeder processes records in hierarchical order:

1. State
2. District
3. Sub-district
4. Village
5. Town

The India country record must already exist before importing
the Kerala hierarchy.

## Import Strategy

- Preserve official LGD codes.
- Validate geographical relationships before importing.
- Resolve parent references using internal MongoDB IDs.
- Prevent duplicate records using source, type and code.
- Insert missing records without overwriting existing records.
- Reject conflicting existing records.
- Use MongoDB transactions for atomic location imports.
- Preserve existing records during repeated seeding.

The location seeder is designed to be idempotent for an unchanged,
consistent dataset.

It is not a synchronization or migration mechanism for updating
existing geographical records.

## Transaction Rollback Verification

A development verification script is available:

```bash
pnpm exec tsx scripts/verify-location-rollback.ts
```

The script uses an isolated temporary database to verify that
a conflicting location record causes the transaction to roll back.

It is intended for local development verification.

## Nationwide Dataset Audit

Run the following command from the backend directory:

```bash
pnpm audit:lgd
```

The audit checks geographical relationships and locality
classification across available state datasets.

The audit is read-only and does not import location records.

### Verified Nationwide Audit Snapshot

| Metric | Count |
|--------|------:|
| States and Union Territories | 36 |
| Ready states | 4 |
| Blocked states | 31 |
| States without locality data | 1 |
| Unique locality records | 677887 |
| Affected locality records | 71607 |
| Unmapped locality records | 16639 |

Ready states in this snapshot:

- Kerala
- Andaman and Nicobar Islands
- Lakshadweep
- Dadra and Nagar Haveli and Daman and Diu

Readiness indicates that the available dataset passes the current
validation rules. It does not guarantee complete geographical
coverage.

Only Kerala has been selected for the current application import.

Nationwide reconciliation remains deferred because the available
parent and locality datasets contain inconsistencies.

The implementation does not guess missing parent relationships
or automatically assign unmapped locality categories.

## Dataset Metadata

- Parent CSV metadata: Last updated 2024-10-07, as observed
  in the available source dataset.
- Village category report date: 2026-12-11.
- Kerala preparation verification date: 2026-12-11.
- Nationwide audit verification date: 2026-12-11.
- Official dataset release version: Not confirmed.
- Licence and redistribution terms: Pending verification.

The processed dataset contains its own generation timestamp.

Source dates and dataset generation dates should not be treated
as interchangeable.

## Security and File Protection

- Raw and processed datasets are excluded from Git.
- API credentials must be stored in local environment files.
- Never commit LGD API keys.
- Use trusted dataset sources.
- Dataset preparation dependencies are development-only.
- Prepare datasets before deploying a production-only installation.

ExcelJS dependency overrides are maintained in the backend
pnpm workspace configuration.

A moderate development-only Glob vulnerability remains in the
ExcelJS transitive dependency tree:

https://github.com/advisories/GHSA-c6wh-w8c3-cv3g

The production dependency audit reported no known vulnerabilities
during verification on 2026-12-11.

Development-only isolation reduces production exposure but does
not resolve the remaining development dependency vulnerability.

## Troubleshooting

### Missing Dataset File

Verify that the required input files exist inside:

```text
datasets/lgd/raw/
```

### Excel Parsing Failure

Verify the workbook format, worksheet name and expected headers.

The current implementation uses the resaved category workbook.

### Geographical Hierarchy Validation Failure

Check that state, district and sub-district codes are consistent
between the parent datasets and the locality report.

Do not bypass validation or guess missing relationships.

### Unmapped Locality Records

Obtain verified locality classification data before preparing
the affected state.

### India Country Record Not Found

Run the country seeder before the location seeder.

### MongoDB Transaction Failure

Verify that MongoDB is configured as a replica set and that the
application is connected to the intended database.

### Existing Location Conflict

Inspect the conflicting record and its parent relationship.

Do not delete or overwrite existing records without verifying
their usage in other application modules.

## Current Scope

Kerala geographical hierarchy preparation and seeding are
implemented and verified.

Additional state imports require dataset reconciliation and
validation before being enabled.

Postal PIN code lookup is handled separately through the external
postal service and is not part of the LGD dataset import.
