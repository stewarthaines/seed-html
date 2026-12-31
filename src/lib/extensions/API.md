# Extension Manager API Documentation

## Overview

The Extension Manager provides unified JavaScript extension management for workspaces, including importing new extensions and managing existing ones. Each book carries its own copy of every extension it uses, in `SOURCE/extensions/` within its workspace.

## Main Classes

### ExtensionManager

Core class for all extension operations including import and workspace integration.

## Core Methods

### Constructor

#### ExtensionManager()

```typescript
constructor(fileStorage: FileStorageAPI)
```

**Input:**

- `fileStorage: FileStorageAPI` - Initialized File Storage API instance

**Output:** `ExtensionManager` instance

**Side Effects:** None (initialization only)

**Usage:**

```typescript
import { FileStorageAPI } from '$lib/storage';
import { ExtensionManager } from '$lib/extensions';

const fileStorage = new FileStorageAPI();
await fileStorage.init();
const extensionManager = new ExtensionManager(fileStorage);
```

## Extension Import Methods

#### importExtension()

```typescript
importExtension(workspaceId: string, file: File, extensionName: string): Promise<ExtensionInfo>
```

**Input:**

- `workspaceId: string` - Target workspace identifier
- `file: File` - JavaScript file to import
- `extensionName: string` - User-confirmed extension name (normalized)

**Output:** `Promise<ExtensionInfo>` - Information about the created extension

**Side Effects:**

- Creates `SOURCE/extensions/{extensionName}/` directory in workspace
- Saves uploaded file to extension directory

**Usage:**

```typescript
const fileInput = document.querySelector('input[type="file"]');
const file = fileInput.files[0];
const detectedName = extensionManager.detectExtensionName(file.name);
const userConfirmedName = await promptUser(detectedName);

const extensionInfo = await extensionManager.importExtension(
  'workspace-123',
  file,
  userConfirmedName
);

console.log('Extension created:', extensionInfo.name);
console.log('Files:', extensionInfo.files.length);
```

## Workspace Extension Management

#### listWorkspaceExtensions()

```typescript
listWorkspaceExtensions(workspaceId: string): Promise<ExtensionInfo[]>
```

**Input:**

- `workspaceId: string` - Target workspace identifier

**Output:** `Promise<ExtensionInfo[]>` - Array of extensions in workspace

**Side Effects:** None (read-only operation)

**Usage:**

```typescript
const workspaceExtensions = await extensionManager.listWorkspaceExtensions('workspace-123');

workspaceExtensions.forEach(ext => {
  console.log(`${ext.name}: ${ext.files.length} files, ${ext.totalSize} bytes`);
});
```

#### deleteWorkspaceExtension()

```typescript
deleteWorkspaceExtension(workspaceId: string, extensionName: string): Promise<void>
```

**Input:**

- `workspaceId: string` - Target workspace identifier
- `extensionName: string` - Extension to delete

**Output:** `Promise<void>`

**Side Effects:** Removes entire extension directory from workspace

**Usage:**

```typescript
await extensionManager.deleteWorkspaceExtension('workspace-123', 'old-extension');
```

## Utility Methods

#### detectExtensionName()

```typescript
detectExtensionName(filename: string): string
```

**Input:**

- `filename: string` - JavaScript filename

**Output:** `string` - Normalized extension name

**Side Effects:** None (pure function)

**Usage:**

```typescript
const name1 = extensionManager.detectExtensionName('markdown-it-13.0.1.min.js');
// Returns: 'markdown-it'

const name2 = extensionManager.detectExtensionName('highlight.js');
// Returns: 'highlight'

const name3 = extensionManager.detectExtensionName('Custom Library.js');
// Returns: 'custom-library'
```

#### validateExtensionFile()

```typescript
validateExtensionFile(file: File): ValidationResult
```

**Input:**

- `file: File` - File to validate

**Output:** `ValidationResult` - Validation status and file type

**Side Effects:** None (read-only validation)

**Usage:**

```typescript
const result = extensionManager.validateExtensionFile(uploadedFile);

if (result.isValid) {
  console.log(`Valid ${result.fileType} file`);
} else {
  console.error(`Invalid file: ${result.error}`);
}
```

## Type Definitions

### ExtensionInfo

```typescript
interface ExtensionInfo {
  name: string; // Extension directory name
  files: ExtensionFile[]; // All JS and license files
  totalSize: number; // Combined size of all files in bytes
  location: 'workspace'; // Where this info was retrieved from
}
```

### ExtensionFile

```typescript
interface ExtensionFile {
  filename: string; // e.g., "markdown-it.min.js", "LICENSE.txt"
  size: number; // File size in bytes
  type: 'javascript' | 'license'; // File type classification
}
```

### ValidationResult

```typescript
interface ValidationResult {
  isValid: boolean; // Whether file passed validation
  fileType: 'javascript' | 'license' | 'unknown';
  error?: string; // Error message if validation failed
}
```

## Error Handling

### Common Exceptions

The Extension Manager throws standard JavaScript errors for various failure scenarios:

#### Extension Name Conflicts

```typescript
// Thrown when importing extension with existing name in workspace
throw new Error(`Extension '${extensionName}' already exists in workspace`);
```

#### File Storage Errors

```typescript
// Thrown when underlying file operations fail
throw new Error(`Failed to write extension file: ${storageError.message}`);
```

#### Validation Errors

```typescript
// Thrown when extension name is invalid
throw new Error(`Invalid extension name: '${extensionName}' contains illegal characters`);
```

### Error Handling Patterns

```typescript
// Basic error handling
try {
  await extensionManager.importExtension(workspaceId, file, name);
} catch (error) {
  if (error.message.includes('already exists')) {
    // Handle name conflict
    showNameConflictDialog(name);
  } else {
    // Handle other errors
    showErrorNotification(error.message);
  }
}
```

## Common Integration Patterns

### Extension Import Workflow

Complete workflow for importing a new extension from file upload:

```typescript
async function handleExtensionImport(workspaceId: string, file: File) {
  try {
    // 1. Validate file
    const validation = extensionManager.validateExtensionFile(file);
    if (!validation.isValid) {
      throw new Error(validation.error);
    }

    // 2. Detect and confirm name
    const detectedName = extensionManager.detectExtensionName(file.name);
    const confirmedName = await promptUserForName(detectedName);

    // 3. Check for conflicts
    const existing = await extensionManager.listWorkspaceExtensions(workspaceId);
    if (existing.some(ext => ext.name === confirmedName)) {
      throw new Error(`Extension '${confirmedName}' already exists`);
    }

    // 4. Import extension
    const extensionInfo = await extensionManager.importExtension(workspaceId, file, confirmedName);

    // 5. Update UI
    showSuccessMessage(`Extension '${extensionInfo.name}' imported successfully`);
    refreshExtensionList();
  } catch (error) {
    showErrorMessage(`Failed to import extension: ${error.message}`);
  }
}
```

## Extension Editors

An extension may carry an editor for its own code block. The contract for authors, with the messages, is in `docs/EXTENSIONS.md`; these are the app's parts.

- `extension-editors.ts`: `extensionEditors(extension, meta)` reads the `editors` field of an installed `extension.json` and leaves out entries this app can't run. `EDITOR_API` is the version of the messages.
- `editor-session.ts`: `EditorSession` decides what an editor sees and changes. `show(page)` sends a chapter's block or gives way to the text, `receive(message)` acts on an editor's message, `refresh()` sends the page again after a theme change, and `close()` returns the chapter's text before and after, for one step of undo. Each showing has its own number, tied to the chapter's open text store: a late change goes to the store it came from, or nowhere.
- `../editor/fenced-block.ts`: `findBlock`, `replaceBlock` (refuses text that would end the block) and `newBlock`.
- `../components/spine/ExtensionEditorFrame.svelte`: the frame, over the editor pane. `SpineView.svelte` owns it, outside the part a chapter load replaces.
- `../infrastructure/fenced-frame.ts`: the fence, shared with the transform engine.

## Internal API Details

### Name Normalization

Extension names are normalized to ensure safe directory names:

```typescript
function normalizeExtensionName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-') // Replace invalid chars with hyphens
    .replace(/-+/g, '-') // Collapse multiple hyphens
    .replace(/^-|-$/g, ''); // Remove leading/trailing hyphens
}
```

## Performance Considerations

### Memory Management

- **Streaming**: Large extension files processed in chunks
- **Cleanup**: Temporary objects released promptly after operations
- **File Handles**: Proper cleanup of File API objects

### Network Optimization

- **No External Requests**: License validation doesn't fetch remote content

## Browser Compatibility

### Required APIs

- **File API**: For file upload and processing
- **Structured Cloning**: For copying extension data
- **Blob/ArrayBuffer**: For file content handling

### Fallback Strategies

- **Error Handling**: Graceful degradation when File API unavailable
- **Memory Limits**: Chunked processing for large extensions

## Testing Considerations

### Unit Test Coverage

- Extension name detection and normalization
- File validation logic
- Error handling scenarios

### Integration Test Scenarios

- End-to-end import workflows
- Multi-file extension handling
- Error recovery and cleanup

### Browser Testing

- File upload handling across browsers
- Large file processing
- Memory usage patterns
- Storage quota behavior
