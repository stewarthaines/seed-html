/**
 * Type definitions for the Extension Manager system
 */

/**
 * Information about an extension in a workspace
 */
export interface ExtensionInfo {
  /** Extension directory name */
  name: string;
  /** All JavaScript and license files */
  files: ExtensionFile[];
  /** Combined size of all files in bytes */
  totalSize: number;
  /** Where this info was retrieved from */
  location: 'workspace';
  /** Project/homepage URL from the extension's copied extension.json, if any */
  url?: string;
}

/**
 * Individual file within an extension
 */
export interface ExtensionFile {
  /** e.g., "markdown-it.min.js", "LICENSE.txt" */
  filename: string;
  /** File size in bytes */
  size: number;
  /** File type classification */
  type: 'javascript' | 'license';
}

/**
 * Result of file validation
 */
export interface ValidationResult {
  /** Whether file passed validation */
  isValid: boolean;
  /** Detected file type */
  fileType: 'javascript' | 'license' | 'unknown';
  /** Error message if validation failed */
  error?: string;
}
