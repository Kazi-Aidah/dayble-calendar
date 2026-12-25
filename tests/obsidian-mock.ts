// Minimal runtime stubs for the `obsidian` module so pure helpers can be unit tested in Node.
export function normalizePath(path: string): string {
    return String(path)
        .replace(/\\/g, '/')
        .replace(/\/+/g, '/')
        .replace(/^\/+|\/+$/g, '');
}

export function sanitizeHTMLToDom(_html: string): DocumentFragment {
    throw new Error('sanitizeHTMLToDom is not available in the Node test environment');
}

export { default as moment } from 'moment';

export function getIconIds(): string[] {
    return [];
}

export class TFile {
    path = '';
    name = '';
    basename = '';
    extension = '';
}
