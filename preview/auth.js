export async function hasHardwareAsync() {
  if (
    !window.isSecureContext ||
    !window.PublicKeyCredential ||
    typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !==
      "function"
  )
    return false;
  return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
}
export async function authenticateAsync() {
  try {
    if (
      !window.isSecureContext ||
      !window.PublicKeyCredential ||
      !(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    )
      return { success: false };
    const random = () => crypto.getRandomValues(new Uint8Array(32));
    const key = "kosh-device-credential";
    const saved = localStorage.getItem(key);
    const credential = saved
      ? await navigator.credentials.get({
          publicKey: {
            challenge: random(),
            allowCredentials: [
              {
                id: Uint8Array.from(atob(saved), (c) => c.charCodeAt(0)),
                type: "public-key",
                transports: ["internal"],
              },
            ],
            userVerification: "required",
            timeout: 60000,
          },
        })
      : await navigator.credentials.create({
          publicKey: {
            rp: { name: "Kosh Test" },
            user: {
              id: random(),
              name: "Local vault",
              displayName: "Kosh test vault",
            },
            challenge: random(),
            pubKeyCredParams: [
              { type: "public-key", alg: -7 },
              { type: "public-key", alg: -257 },
            ],
            authenticatorSelection: {
              authenticatorAttachment: "platform",
              userVerification: "required",
            },
            timeout: 60000,
          },
        });
    if (!credential || credential.authenticatorAttachment === "cross-platform")
      return { success: false };
    const data = saved
      ? credential.response.authenticatorData
      : credential.response.getAuthenticatorData();
    if ((new Uint8Array(data)[32] & 5) !== 5) return { success: false };
    if (!saved)
      localStorage.setItem(
        key,
        credential.id
          ? btoa(String.fromCharCode(...new Uint8Array(credential.rawId)))
          : "",
      );
    return { success: true };
  } catch {
    return { success: false };
  }
}
