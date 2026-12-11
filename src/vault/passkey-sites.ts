/**
 * Catálogo incluido en la app de sitios que aceptan passkeys. Se actualiza con cada versión;
 * no se consulta ningún servicio desde el dispositivo. Ampliable por PR.
 */
export const PASSKEY_SITES: Record<string, string> = {
  'google.com': 'https://myaccount.google.com/signinoptions/passkeys',
  'github.com': 'https://github.com/settings/security',
  'microsoft.com': 'https://account.microsoft.com/security',
  'apple.com': 'https://account.apple.com',
  'amazon.com': 'https://www.amazon.com/ax/account/manage',
  'paypal.com': 'https://www.paypal.com/myaccount/security',
  'linkedin.com': 'https://www.linkedin.com/mypreferences/d/sign-in-and-security',
  'x.com': 'https://x.com/settings/security',
};

export const PASSKEY_DOMAINS = new Set(Object.keys(PASSKEY_SITES));
