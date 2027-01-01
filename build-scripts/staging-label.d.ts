import type { HtmlTagDescriptor, Plugin } from 'vite';

export function stagingTags(text: string): HtmlTagDescriptor[];
export function stagingLabel(branch: string | undefined): Plugin | null;
