/**
 * File security utilities for SARGS document management.
 * Provides MIME type validation and malware scan placeholder.
 */

export const MIME_ALLOWLIST = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/gif",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
] as const;

export type AllowedMimeType = (typeof MIME_ALLOWLIST)[number];

/**
 * Validates a MIME type against the allowed list.
 * Returns true if the MIME type is in the allowlist.
 */
export function isAllowedMimeType(mimeType: string): mimeType is AllowedMimeType {
  return (MIME_ALLOWLIST as readonly string[]).includes(mimeType);
}

/**
 * Placeholder malware scanner.
 * TODO: Wire this to ClamAV or a cloud AV service (e.g. VirusTotal, ClamAV via REST).
 *
 * @param storagePath  The Supabase storage path of the uploaded file.
 * @param mimeType     The MIME type of the file.
 * @returns            { clean: boolean; message: string }
 */
export async function scanFileForMalware(
  storagePath: string,
  mimeType: string,
): Promise<{ clean: boolean; message: string }> {
  // Placeholder: log a warning and return pending status.
  // Replace this body with a real AV scan integration.
  console.warn(
    `[file-security] Malware scan pending for path="${storagePath}" mime="${mimeType}". ` +
      "Wire scanFileForMalware() to ClamAV or a cloud AV service before production.",
  );
  return { clean: true, message: "scan_pending" };
}
