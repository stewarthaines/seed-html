# Book Source (SOURCE/) API Documentation

## Overview

A workspace keeps the book's source — plain-text chapters, settings, transform scripts, extensions, plugin data — under `SOURCE/`. A packaged book carries that tree as a `SOURCE/` folder of plain files at the container root, with a generated `SOURCE/README.txt` and a package link to it (see `docs/EPUB_EMBEDDING.md`). Books packaged earlier carry the same tree in a `SEED.zip` (older: `SOURCE.zip`) archive, which import still reads.

**Main Classes:**

- `SourceManager` - collecting the source for packaging, importing it from a book, and managing the SOURCE/ structure
- Integration points with `EPUBPackager`, `EPUBUnpacker`, and `WorkspaceManager`

## Core Files

- **`source-manager.ts`** - The SourceManager class
- **`source-utils.ts`** - Path validation, classification, the reserved README name, legacy archive names
- **`source-readme.ts`** - The generated `SOURCE/README.txt` text
- **`types.ts`** - TypeScript interfaces and type definitions
- **`index.ts`** - API exports

## Key Features

- Source as plain container files: anyone who unzips the book sees it
- One import path for a `SOURCE/` folder and a legacy archive, with per-file skips for bad names
- Track-changes base snapshots shipped as diffs when smaller, rehydrated on import
- Automatic SOURCE/ directory structure initialization
- File type classification and statistics

## Class Documentation

### SourceManager

#### constructor()

```typescript
constructor(private fileStorage: FileStorageAPI)
```

**Input:**

- `fileStorage: FileStorageAPI` - File storage instance for workspace operations

**Output:** `SourceManager` instance

**Side Effects:** None (dependencies are stored for later use)

**Usage:**

```typescript
import { FileStorageAPI } from '$lib/storage';
import { SourceManager } from '$lib/source';

const storage = new FileStorageAPI();
const sourceManager = new SourceManager(storage);
```

#### collectSourceFiles()

```typescript
async collectSourceFiles(workspaceId: string): Promise<{
  files: { path: string; content: ArrayBuffer }[];
  skipped: { name: string; reason: string }[];
}>
```

The workspace's SOURCE/ files as they go into a packaged book, each at its workspace path. `EPUBPackager` adds them to the EPUB, followed by the generated README and the package link.

- Track-changes bases (`SOURCE/main/<path>`) go as `SOURCE/main/<path>.patch` when the diff against the current content is smaller.
- A workspace `SOURCE/README.txt` (any case) is skipped with reason `reserved name`; names import would refuse are skipped with reason `invalid path`. Both are logged.
- Throws `Workspace … not found` and `Failed to read file …`.

#### importSourceEntries()

```typescript
async importSourceEntries(workspaceId: string, entries: SourceEntry[]): Promise<SourceImportResult>
```

Writes a book's SOURCE/ files into the workspace, whether they came from the book's `SOURCE/` folder or a legacy archive. `EPUBUnpacker` calls it for the folder; `extractSourceZip` calls it for an archive.

**Input:**

- `workspaceId: string` - Target workspace
- `entries: SourceEntry[]` - `{ name, read() }` per file; `name` as found in the book or archive

**Output:** `SourceImportResult` - `written` (workspace paths) and `skipped` (`{ name, reason }`)

**Rules:**

- A name that is not a valid SOURCE path (traversal, `.DS_Store`, `Thumbs.db`, reserved Windows names) skips that one file with reason `invalid path`; the rest import.
- `SOURCE/README.txt` (any case) is skipped with reason `generated`: packaging writes it fresh every time and it is never kept in the workspace. The name is reserved; see `SOURCE_README_PATH` and `isSourceReadme`.
- Current files are written before track-changes bases, so a `SOURCE/main/<path>.patch` can be rehydrated against the current content. A patch that cannot be applied is skipped and reported.
- When a full base `SOURCE/main/<path>` and its `.patch` both arrive, the full copy wins.
- A storage write failure throws `Failed to write file …`.

#### extractSourceZip()

```typescript
async extractSourceZip(workspaceId: string, sourceZipBlob: Blob): Promise<SourceImportResult>
```

Imports a legacy editor-source archive (`SEED.zip`, or the older `SOURCE.zip`) by passing its entries to `importSourceEntries`. Same rules and result.

#### hasSourceFiles()

```typescript
async hasSourceFiles(workspaceId: string): Promise<boolean>
```

**Input:**

- `workspaceId: string` - Workspace to check for SOURCE/ files

**Output:** `Promise<boolean>` - True if SOURCE/ directory contains files

**Side Effects:** None (read-only operation)

**Usage:**

```typescript
const hasSource = await sourceManager.hasSourceFiles('workspace-123');
if (hasSource) {
  console.log('Workspace has SOURCE/ files');
}
```

#### listSourceFiles()

```typescript
async listSourceFiles(workspaceId: string): Promise<SourceFileInfo[]>
```

**Input:**

- `workspaceId: string` - Workspace to enumerate SOURCE/ files

**Output:** `Promise<SourceFileInfo[]>` - Array of SOURCE/ file information

**Side Effects:** None (read-only operation)

**Usage:**

```typescript
const sourceFiles = await sourceManager.listSourceFiles('workspace-123');
for (const file of sourceFiles) {
  console.log(`${file.path} (${file.type}): ${file.size} bytes`);
}
```

#### initializeSourceStructure()

```typescript
async initializeSourceStructure(workspaceId: string): Promise<void>
```

**Input:**

- `workspaceId: string` - Workspace to initialize SOURCE/ structure

**Output:** `Promise<void>` - Resolves when structure is created

**Side Effects:**

- Creates `SOURCE/settings.json` with default content
- Directories are created implicitly when files are written to them

**Usage:**

```typescript
await sourceManager.initializeSourceStructure('workspace-123');
console.log('SOURCE/ structure initialized');
```

#### validateSourceStructure()

```typescript
async validateSourceStructure(workspaceId: string): Promise<SourceValidation>
```

**Input:**

- `workspaceId: string` - Workspace to validate SOURCE/ structure

**Output:** `Promise<SourceValidation>` - Validation results with errors/warnings

**Side Effects:** None (read-only operation)

**Usage:**

```typescript
const validation = await sourceManager.validateSourceStructure('workspace-123');
if (!validation.isValid) {
  console.error('SOURCE/ validation errors:', validation.errors);
}
console.log(`Found ${validation.fileCount} files, ${validation.totalSize} bytes`);
```

#### getSourceDirectoryStats()

```typescript
async getSourceDirectoryStats(workspaceId: string): Promise<SourceStats>
```

**Input:**

- `workspaceId: string` - Workspace to analyze SOURCE/ statistics

**Output:** `Promise<SourceStats>` - Detailed statistics about SOURCE/ directory

**Side Effects:** None (read-only operation)

**Usage:**

```typescript
const stats = await sourceManager.getSourceDirectoryStats('workspace-123');
console.log(`Total: ${stats.totalFiles} files`);
console.log(`Text sources: ${stats.directories.text}`);
console.log(`Scripts: ${stats.directories.scripts}`);
console.log(`Extensions: ${stats.directories.extensions}`);
```

## Type Definitions

```typescript
interface SourceFileInfo {
  path: string; // Relative path within SOURCE/
  size: number; // File size in bytes
  type: 'settings' | 'text' | 'script' | 'extension' | 'other';
  lastModified?: Date; // Last modification time (if available)
}

interface SourceValidation {
  isValid: boolean; // Overall validation status
  errors: string[]; // Critical errors that prevent functionality
  warnings: string[]; // Non-critical issues
  fileCount: number; // Total number of SOURCE/ files
  totalSize: number; // Total size of SOURCE/ directory in bytes
  hasSettings: boolean; // Whether settings.json exists
}

interface SourceStats {
  totalFiles: number; // Total file count
  totalSize: number; // Total size in bytes
  directories: {
    text: number; // Files in SOURCE/text/
    scripts: number; // Files in SOURCE/scripts/
    extensions: number; // Files in SOURCE/extensions/
  };
  hasSettingsFile: boolean; // Whether settings.json exists
}
```

## Common Integration Patterns

### EPUB Packaging with the source

```typescript
import { SourceManager } from '$lib/source';
import { EPUBPackager } from '$lib/epub';
import { FileStorageAPI } from '$lib/storage';

// Package workspace to EPUB with its source
async function packageEPUBWithSource(workspaceId: string) {
  const storage = new FileStorageAPI();
  const sourceManager = new SourceManager(storage);
  const packager = new EPUBPackager(storage);

  // Check if workspace has SOURCE/ files
  if (await sourceManager.hasSourceFiles(workspaceId)) {
    console.log('Including the SOURCE/ folder in the EPUB package');
  }

  // Package normally - EPUBPackager adds SOURCE/, its README and the link
  const result = await packager.packageWorkspace(workspaceId);
  return result.epubBlob;
}
```

### EPUB Unpacking with the source

```typescript
import { SourceManager } from '$lib/source';
import { EPUBUnpacker } from '$lib/epub';
import { Zip } from '$lib/zip';

// Unpack EPUB, importing its source
async function unpackEPUBWithSource(epubBuffer: ArrayBuffer, workspaceId: string) {
  const zip = new Zip(epubBuffer);
  const storage = new FileStorageAPI();
  const sourceManager = new SourceManager(storage);
  const unpacker = new EPUBUnpacker(storage);

  // Unpack normally - EPUBUnpacker imports a SOURCE/ folder, or a root SEED.zip /
  // SOURCE.zip, through importSourceEntries
  const result = await unpacker.extractToWorkspace(zip, workspaceId, 'OEBPS/content.opf');

  // Validate SOURCE/ structure if it was extracted
  if (await sourceManager.hasSourceFiles(workspaceId)) {
    const validation = await sourceManager.validateSourceStructure(workspaceId);
    console.log('SOURCE/ validation:', validation);
  }

  return result;
}
```

### New Workspace Creation

```typescript
import { SourceManager } from '$lib/source';
import { WorkspaceManager } from '$lib/workspace';

// Create new workspace with SOURCE/ structure
async function createWorkspaceWithSource(metadata: EPUBMetadata) {
  const storage = new FileStorageAPI();
  const sourceManager = new SourceManager(storage);
  const workspaceManager = new WorkspaceManager(storage);

  // Create workspace with EPUB structure
  const workspaceId = await workspaceManager.createWorkspace(metadata);

  // Initialize SOURCE/ structure
  await sourceManager.initializeSourceStructure(workspaceId);

  // Verify initialization
  const validation = await sourceManager.validateSourceStructure(workspaceId);
  if (!validation.isValid) {
    throw new Error(`SOURCE/ initialization failed: ${validation.errors.join(', ')}`);
  }

  return workspaceId;
}
```

### SOURCE/ Directory Management

```typescript
import { SourceManager } from '$lib/source';

// Manage SOURCE/ directory contents
async function manageSourceDirectory(workspaceId: string) {
  const storage = new FileStorageAPI();
  const sourceManager = new SourceManager(storage);

  // Get current statistics
  const stats = await sourceManager.getSourceDirectoryStats(workspaceId);
  console.log('Current SOURCE/ stats:', stats);

  // List all SOURCE/ files
  const files = await sourceManager.listSourceFiles(workspaceId);

  // Group files by type
  const textFiles = files.filter(f => f.type === 'text');
  const scriptFiles = files.filter(f => f.type === 'script');
  const extensionFiles = files.filter(f => f.type === 'extension');

  console.log(`Text sources: ${textFiles.length}`);
  console.log(`Scripts: ${scriptFiles.length}`);
  console.log(`Extensions: ${extensionFiles.length}`);

  // Validate structure
  const validation = await sourceManager.validateSourceStructure(workspaceId);
  if (validation.warnings.length > 0) {
    console.warn('SOURCE/ warnings:', validation.warnings);
  }
}
```

## Error Handling

The SourceManager uses specific error types for different failure scenarios:

```typescript
try {
  const { files, skipped } = await sourceManager.collectSourceFiles(workspaceId);
} catch (error) {
  if (error.message.includes('not found')) {
    // Handle a missing workspace
  } else if (error.message.includes('Failed to read file')) {
    // Handle file access errors
  } else {
    // Handle other errors
  }
}
```

Common error scenarios:

- **Missing SOURCE/ directory** - No SOURCE/ files to package
- **File access errors** - Permission or storage failures
- **Invalid file structure** - Corrupted or malformed SOURCE/ content
- **Validation failures** - SOURCE/ structure doesn't meet requirements

## Testing

**Comprehensive unit tests** covering all SourceManager methods:

- Mock File Storage API integration
- Round-trip collection and import, through a folder and a legacy archive
- Edge cases: empty directories, large files, corrupted ZIPs
- Error handling and validation scenarios
- Integration with EPUB packaging/unpacking workflows

Run tests with: `npm test src/lib/source`

## Performance Notes

- **Memory efficiency**: Simple in-memory operations for SOURCE/ files
- **No streaming**: Relies on browser memory limits for simplicity
- **Compression**: SOURCE/ files are compressed per file by the packager, like the book's own files
- **File classification**: Automatic type detection based on path and content
- **Validation caching**: Validation results can be cached for performance

## Integration Notes

- **File Storage API**: Seamless integration with OPFS/IndexedDB backends
- **ZIP Library**: `Zip` reads legacy archives
- **EPUB Workflows**: Automatic SOURCE/ handling in packaging/unpacking
- **Workspace Management**: SOURCE/ structure initialization and validation
- **Transform Pipeline**: Ready for settings.json and script file management
