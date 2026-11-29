
/**
 * The person's own redaction rules, on top of the built-in ones.
 */
export type PrivacySettings = { 
/**
 * CSS selectors whose elements are masked in screenshots and recordings.
 */
maskSelectors: Array<string>, 
/**
 * Header names whose values are redacted, such as `x-api-key`.
 */
sensitiveHeaders: Array<string>, 
/**
 * Regular expressions (JavaScript syntax) whose matches are redacted.
 */
sensitivePatterns: Array<string>, };
