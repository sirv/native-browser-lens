
export type UploadChunk = { 
/**
 * A UUID the client chose for this upload.
 */
upload: string, 
/**
 * Where this chunk starts; it must equal the bytes received so far.
 */
offset: number, 
/**
 * Base64.
 */
data: string, 
/**
 * The last chunk: the daemon stores the file and replies with its blob.
 */
done: boolean, mediaType: string, };
