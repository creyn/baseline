// The API's rowVersion is the base64 of an 8-byte database rowversion (contract: RowVersion).
// The mock keeps it as a counter: every change of the version adds one.
export function nextRowVersion(rowVersion: string): string {
  let counter = 0n;
  for (const char of atob(rowVersion)) {
    counter = (counter << 8n) | BigInt(char.charCodeAt(0));
  }
  counter += 1n;

  const bytes: number[] = [];
  for (let i = 0; i < 8; i++) {
    bytes.unshift(Number(counter & 0xffn));
    counter >>= 8n;
  }
  return btoa(String.fromCharCode(...bytes));
}
