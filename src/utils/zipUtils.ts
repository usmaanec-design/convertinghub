import JSZip from 'jszip';

/**
 * Returns a file name that is unique within the ZIP, appending
 * " (1)", " (2)", ... before the extension when the name is taken.
 * JSZip silently overwrites an entry added under a name that already
 * exists, so two uploaded files sharing a name would otherwise
 * collapse into a single file in the downloaded ZIP.
 */
export function getUniqueZipName(
  usedNames: Set<string>,
  name: string
): string {
  if (!usedNames.has(name)) {
    usedNames.add(name);
    return name;
  }
  const dotIndex = name.lastIndexOf('.');
  const base = dotIndex > 0 ? name.slice(0, dotIndex) : name;
  const extension = dotIndex > 0 ? name.slice(dotIndex) : '';
  let counter = 1;
  let candidate = `${base} (${counter})${extension}`;
  while (usedNames.has(candidate)) {
    counter += 1;
    candidate = `${base} (${counter})${extension}`;
  }
  usedNames.add(candidate);
  return candidate;
}

/**
 * Adds every file to the ZIP under a unique name, so no file is lost
 * when several files share the same name (e.g. test-photo.jpg twice).
 */
export function addFilesToZip(zip: JSZip, files: File[]): void {
  const usedNames = new Set<string>();
  files.forEach((file) => {
    zip.file(getUniqueZipName(usedNames, file.name), file);
  });
}
