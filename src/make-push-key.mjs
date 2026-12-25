// Prints a new key for phone notifications. Keep it secret, and keep the same one: changing it stops
// notifications on every phone that has already agreed to them.
const { privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", privateKey);
console.log(JSON.stringify({ kty, crv, x, y, d }));
