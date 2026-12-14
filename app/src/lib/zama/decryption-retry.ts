/** Relayer ACL indexing can lag a confirmed view. Retry reads only, never wallet writes. */
export async function retryDecryption<T>(read: () => Promise<T>, pause: () => Promise<void> = () => new Promise(resolve => setTimeout(resolve, 2000))): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await read(); }
    catch (error) {
      if (attempt === 3 || typeof error !== "object" || error === null || !("code" in error) || !["NOT_ENTITLED", "DECRYPTION_FAILED"].includes(String(error.code))) throw error;
      await pause();
    }
  }
}
