import * as client from 'openid-client';

export function readOidcEnvironment(environment) {
  const config = {
    publicOrigin: environment.CREASECRAFT_ORIGIN,
    issuer: environment.CREASECRAFT_OIDC_ISSUER,
    clientId: environment.CREASECRAFT_OIDC_CLIENT_ID,
    clientSecret: environment.CREASECRAFT_OIDC_CLIENT_SECRET,
    tokenAuthMethod: environment.CREASECRAFT_OIDC_TOKEN_AUTH_METHOD,
  };
  if (!config.issuer && !config.clientId && !config.clientSecret) return null;
  return config;
}

function httpsUrl(input, label) {
  if (!input || typeof input !== 'string') throw new Error(`Set ${label}.`);
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error(`${label} must be an HTTPS URL without credentials, query or fragment.`);
  }
  return url;
}

export async function createOidcProvider(options, { customFetch } = {}) {
  if (!options) return null;
  const publicUrl = httpsUrl(options.publicOrigin, 'CREASECRAFT_ORIGIN');
  if (publicUrl.pathname !== '/') throw new Error('CREASECRAFT_ORIGIN must be an origin without a path.');
  const issuer = httpsUrl(options.issuer, 'CREASECRAFT_OIDC_ISSUER');
  if (issuer.pathname.split('/').includes('.well-known')) throw new Error('Configure the issuer URL for OIDC discovery.');
  const { clientId, clientSecret } = options;
  if (!clientId || !clientSecret) throw new Error('Set the OIDC client ID and secret.');
  const redirectUri = new URL('/api/auth/callback', publicUrl).href;
  const authMethod = options.tokenAuthMethod ?? 'client_secret_basic';
  const supportedAuth = {
    client_secret_basic: client.ClientSecretBasic,
    client_secret_post: client.ClientSecretPost,
  };
  if (!Object.hasOwn(supportedAuth, authMethod)) throw new Error('Choose a supported OIDC client authentication method.');
  const config = await client.discovery(issuer, clientId, {
    redirect_uris: [redirectUri],
    token_endpoint_auth_method: authMethod,
  }, supportedAuth[authMethod](clientSecret), {
    timeout: 7,
    execute: [client.enableNonRepudiationChecks],
    ...(customFetch ? { [client.customFetch]: customFetch } : {}),
  });
  const metadata = config.serverMetadata();
  if (new URL(metadata.issuer).href !== issuer.href) throw new Error('The discovered OIDC issuer does not match its configuration.');
  // A provider omitting the optional discovery field still gets an S256 challenge.
  if (metadata.code_challenge_methods_supported && !metadata.code_challenge_methods_supported.includes('S256')) {
    throw new Error('The OIDC provider must support S256 PKCE.');
  }
  return {
    origin: publicUrl.origin,
    async begin() {
      const verifier = client.randomPKCECodeVerifier();
      const state = client.randomState();
      const nonce = client.randomNonce();
      const authorization = client.buildAuthorizationUrl(config, {
        redirect_uri: redirectUri,
        scope: 'openid profile email',
        code_challenge: await client.calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
        state,
        nonce,
      });
      if (authorization.protocol !== 'https:') throw new Error('The OIDC authorization endpoint must use HTTPS.');
      return { authorization: authorization.href, verifier, state, nonce };
    },
    async complete(queryString, flow) {
      const callback = new URL(redirectUri);
      callback.search = queryString;
      const tokens = await client.authorizationCodeGrant(config, callback, {
        expectedState: flow.state,
        expectedNonce: flow.nonce,
        pkceCodeVerifier: flow.verifier,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims?.sub || claims.iss !== metadata.issuer) throw new Error('The OIDC identity is incomplete.');
      let profile = claims;
      if ((!profile.email || profile.email_verified !== true) && metadata.userinfo_endpoint) {
        profile = await client.fetchUserInfo(config, tokens.access_token, claims.sub);
      }
      return {
        issuer: claims.iss,
        subject: claims.sub,
        email: profile.email,
        emailVerified: profile.email_verified === true,
        displayName: profile.name ?? profile.preferred_username ?? claims.name,
      };
    },
  };
}
