export const MAX_BACKUP_BYTES = 128 * 1024 * 1024
export const MAX_BACKUP_OBSERVATIONS = 10_000
export const MAX_BACKUP_CHECKLISTS = 1000
export const MAX_CSV_BYTES = 8 * 1024 * 1024
export const MAX_CSV_ROWS = 10_000

export const keepExistingCopies = 'No records changed. Keep the journal on this device and keep any existing backups.'

export const bothObservationLimits = 'Neither a full JSON backup nor a CSV of the whole journal is available: both formats are limited to 10,000 observations.'
