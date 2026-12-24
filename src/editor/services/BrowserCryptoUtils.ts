export function isWebCryptoSha256Available(): boolean {
    return typeof globalThis.crypto !== "undefined"
        && typeof globalThis.crypto.subtle?.digest === "function";
}

export async function computeSha256Hex(data: Uint8Array): Promise<string> {
    if (!isWebCryptoSha256Available()) {
        throw new Error("Web Crypto SHA-256 is unavailable in the current environment.");
    }
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", copy.buffer));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
