export interface MedianGoogleLoginResult {
  type?: string;
  idToken?: string;
  accessToken?: string;
  state?: string;
  error?: string;
}

export interface MedianGoogleAuthNamespace {
  login?: (options: {
    callback?: (response: MedianGoogleLoginResult) => void;
    redirectUri?: string;
    scope?: string;
    state?: string;
  }) => void | Promise<MedianGoogleLoginResult>;
  logout?: (options?: { callback?: () => void }) => void | Promise<void>;
}

export interface MedianBridgeLike {
  socialLogin?: {
    google?: MedianGoogleAuthNamespace;
  };
  auth?: {
    google?: MedianGoogleAuthNamespace;
  };
  window?: {
    open?: (url: string, mode?: 'blank' | 'internal' | 'external' | 'appbrowser') => void;
  };
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface AuthWindowLike {
  median?: MedianBridgeLike;
  gonative?: MedianBridgeLike;
  median_library_ready?: () => void;
  gonative_library_ready?: () => void;
  self?: unknown;
  top?: unknown;
  sessionStorage?: StorageLike;
  location?: {
    href: string;
    search: string;
    hash: string;
    pathname: string;
  };
  history?: {
    replaceState: (data: unknown, unused: string, url?: string | URL | null) => void;
  };
}

export interface NavigatorLike {
  userAgent?: string;
  maxTouchPoints?: number;
}

export interface GoogleAuthOutcome {
  status: 'signed_in' | 'redirecting' | 'cancelled';
  method: 'median-native' | 'popup' | 'redirect' | 'url-token';
}

export type GoogleAuthErrorCategory =
  | 'popup-closed-by-user'
  | 'unauthorized-domain'
  | 'operation-not-allowed'
  | 'redirect-cancelled-by-user'
  | 'network-error'
  | 'invalid-oauth-config'
  | 'unknown';

export interface ClassifiedAuthError {
  category: GoogleAuthErrorCategory;
  code: string;
  message: string;
}

export interface AdaptiveAuthDeps<TCredential> {
  signInWithPopup: () => Promise<unknown>;
  signInWithRedirect: () => Promise<unknown>;
  getRedirectResult: () => Promise<{ user?: unknown } | null>;
  createGoogleCredential: (idToken: string | null, accessToken: string | null) => TCredential;
  signInWithCredential: (credential: TCredential) => Promise<unknown>;
  signOut: () => Promise<void>;
  hasAuthenticatedUser?: () => boolean;
}

export const REDIRECT_PENDING_KEY = 'sharp_google_redirect_pending_v1';

export function getMedianBridge(win: AuthWindowLike | undefined): MedianBridgeLike | null {
  if (!win) return null;
  return win.median ?? win.gonative ?? null;
}

export function isMedianEnvironment(
  win: AuthWindowLike | undefined,
  nav: NavigatorLike | undefined
): boolean {
  if (getMedianBridge(win)) return true;
  const ua = nav?.userAgent ?? '';
  return /\b(median|gonative)\b|MedianAndroid|MedianIOS|GoNativeAndroid|GoNativeIOS/i.test(ua);
}

export function isAndroidWebView(nav: NavigatorLike | undefined): boolean {
  const ua = nav?.userAgent ?? '';
  if (!/Android/i.test(ua)) return false;
  return /;\s*wv\b|\bwv\)|MedianAndroid|GoNativeAndroid/i.test(ua);
}

export function isAndroidDevice(nav: NavigatorLike | undefined): boolean {
  const ua = nav?.userAgent ?? '';
  return /\bAndroid\b/i.test(ua);
}

export function isMobileDevice(nav: NavigatorLike | undefined): boolean {
  const ua = nav?.userAgent ?? '';
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
}

export function isEmbeddedWebView(
  win: AuthWindowLike | undefined,
  nav: NavigatorLike | undefined
): boolean {
  return isMedianEnvironment(win, nav) || isAndroidWebView(nav);
}

export function shouldUseRedirectForEnvironment(
  win: AuthWindowLike | undefined,
  nav: NavigatorLike | undefined
): boolean {
  if (isInIframe(win)) return false;
  return isEmbeddedWebView(win, nav) || isAndroidDevice(nav) || isMobileDevice(nav);
}

export function isInIframe(win: AuthWindowLike | undefined): boolean {
  if (!win) return false;
  try {
    return win.self !== win.top;
  } catch {
    return true;
  }
}

export function getMedianGoogleLoginFn(
  bridge: MedianBridgeLike | null
): MedianGoogleAuthNamespace['login'] | null {
  const fn = bridge?.socialLogin?.google?.login ?? bridge?.auth?.google?.login;
  return typeof fn === 'function' ? fn : null;
}

export function getMedianGoogleLogoutFn(
  bridge: MedianBridgeLike | null
): MedianGoogleAuthNamespace['logout'] | null {
  const fn = bridge?.socialLogin?.google?.logout ?? bridge?.auth?.google?.logout;
  return typeof fn === 'function' ? fn : null;
}

export function extractAuthErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const codeVal = (err as { code?: unknown }).code;
    if (typeof codeVal === 'string' && codeVal.trim()) return codeVal.trim();
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const match = msg.match(/\b(auth\/[a-z0-9-]+)\b/i);
  return match ? match[1].toLowerCase() : '';
}

export function isUserCancellationError(errOrMessage: unknown): boolean {
  const code = extractAuthErrorCode(errOrMessage).toLowerCase();
  const raw = errOrMessage instanceof Error ? errOrMessage.message : String(errOrMessage ?? '');
  const combined = `${code} ${raw}`.toLowerCase();
  return (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/redirect-cancelled-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    combined.includes('user_cancelled') ||
    combined.includes('canceled') ||
    combined.includes('cancelled') ||
    combined.includes('12501') ||
    combined.includes('dismissed')
  );
}

export function isPopupUnsupportedError(err: unknown): boolean {
  const code = extractAuthErrorCode(err).toLowerCase();
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const combined = `${code} ${msg}`.toLowerCase();
  return (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/web-storage-unsupported' ||
    combined.includes('popup-blocked') ||
    combined.includes('operation-not-supported-in-this-environment')
  );
}

export function classifyGoogleAuthError(
  err: unknown,
  context: { insideMedian?: boolean; insideMobile?: boolean } = {}
): ClassifiedAuthError {
  const code = extractAuthErrorCode(err).toLowerCase();
  const raw = err instanceof Error ? err.message : String(err ?? 'Sign-in could not be completed.');
  const lower = `${code} ${raw}`.toLowerCase();

  if (code === 'auth/popup-closed-by-user') {
    return {
      category: 'popup-closed-by-user',
      code,
      message:
        context.insideMedian || context.insideMobile
          ? 'Sign-in popup was closed by the mobile container before completion. Redirect sign-in or Median Social Login is required for Android APK.'
          : 'The Google Sign-In popup was closed before sign-in finished. Please keep the sign-in window open until login completes.',
    };
  }

  if (
    code === 'auth/redirect-cancelled-by-user' ||
    lower.includes('user_cancelled') ||
    lower.includes('12501') ||
    lower.includes('cancelled') ||
    lower.includes('canceled')
  ) {
    return {
      category: 'redirect-cancelled-by-user',
      code: code || 'auth/redirect-cancelled-by-user',
      message: 'Google Sign-In was cancelled before completion. Tap Sign in with Google whenever you are ready to try again.',
    };
  }

  if (code === 'auth/unauthorized-domain' || lower.includes('unauthorized-domain')) {
    return {
      category: 'unauthorized-domain',
      code: code || 'auth/unauthorized-domain',
      message:
        'This domain is not listed under Firebase Authentication > Settings > Authorized domains. Please authorize the app domain in Firebase Console.',
    };
  }

  if (code === 'auth/operation-not-allowed' || lower.includes('operation-not-allowed')) {
    return {
      category: 'operation-not-allowed',
      code: code || 'auth/operation-not-allowed',
      message:
        'Google Sign-In is disabled in Firebase Authentication. Enable the Google provider under Authentication > Sign-in method in Firebase Console.',
    };
  }

  if (
    code === 'auth/network-request-failed' ||
    code === 'auth/timeout' ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('offline') ||
    lower.includes('timed out')
  ) {
    return {
      category: 'network-error',
      code: code || 'auth/network-request-failed',
      message:
        'Network failure while reaching Google Sign-In. Check your internet connection and try again.',
    };
  }

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/invalid-oauth-client-id' ||
    code === 'auth/configuration-not-found' ||
    code === 'auth/invalid-api-key' ||
    code === 'auth/app-not-authorized' ||
    lower.includes('redirect_uri_mismatch') ||
    lower.includes('disallowed_useragent') ||
    lower.includes('invalid_client') ||
    lower.includes('oauth') ||
    lower.includes('developer_error')
  ) {
    return {
      category: 'invalid-oauth-config',
      code: code || 'auth/invalid-oauth-config',
      message:
        'Invalid or incomplete Google OAuth configuration. Verify your Web/Android OAuth Client IDs, SHA fingerprints, and Authorized Redirect URIs in Google Cloud & Firebase Console.',
    };
  }

  return {
    category: 'unknown',
    code,
    message: raw || 'Google Sign-In could not be completed. Please try again.',
  };
}

export function formatFriendlyAuthError(err: unknown, insideMedian: boolean): string {
  return classifyGoogleAuthError(err, { insideMedian }).message;
}

function markPendingRedirect(win: AuthWindowLike | undefined): void {
  try {
    win?.sessionStorage?.setItem(
      REDIRECT_PENDING_KEY,
      JSON.stringify({ startedAt: Date.now() })
    );
  } catch {
    // Ignore restricted sessionStorage environments
  }
}

export function hasPendingRedirect(win: AuthWindowLike | undefined, maxAgeMs = 10 * 60 * 1000): boolean {
  try {
    const raw = win?.sessionStorage?.getItem(REDIRECT_PENDING_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { startedAt?: number };
    return typeof parsed.startedAt === 'number' && Date.now() - parsed.startedAt < maxAgeMs;
  } catch {
    return false;
  }
}

export function clearPendingRedirect(win: AuthWindowLike | undefined): void {
  try {
    win?.sessionStorage?.removeItem(REDIRECT_PENDING_KEY);
  } catch {
    // Ignore restricted sessionStorage environments
  }
}

export async function waitForMedianBridge(
  win: AuthWindowLike | undefined,
  nav: NavigatorLike | undefined,
  timeoutMs = 1200
): Promise<MedianBridgeLike | null> {
  const existing = getMedianBridge(win);
  if (getMedianGoogleLoginFn(existing)) {
    return existing;
  }
  if (!win || !isMedianEnvironment(win, nav)) {
    return existing;
  }

  return new Promise<MedianBridgeLike | null>((resolve) => {
    let settled = false;
    const prevMedianReady = win.median_library_ready;
    const prevGoNativeReady = win.gonative_library_ready;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearInterval(pollTimer);
      clearTimeout(timeoutTimer);
      resolve(getMedianBridge(win));
    };

    win.median_library_ready = () => {
      try {
        prevMedianReady?.();
      } catch {
        // Ignore third-party callback failures
      }
      if (getMedianGoogleLoginFn(getMedianBridge(win))) {
        finish();
      }
    };

    win.gonative_library_ready = () => {
      try {
        prevGoNativeReady?.();
      } catch {
        // Ignore third-party callback failures
      }
      if (getMedianGoogleLoginFn(getMedianBridge(win))) {
        finish();
      }
    };

    const pollTimer = setInterval(() => {
      if (getMedianGoogleLoginFn(getMedianBridge(win))) {
        finish();
      }
    }, 50);

    const timeoutTimer = setTimeout(() => {
      finish();
    }, timeoutMs);
  });
}

export function extractGoogleTokensFromUrl(location: AuthWindowLike['location'] | undefined): {
  idToken: string | null;
  accessToken: string | null;
  error: string | null;
  hasAuthParams: boolean;
} {
  if (!location) {
    return { idToken: null, accessToken: null, error: null, hasAuthParams: false };
  }
  const searchParams = new URLSearchParams(
    location.search.startsWith('?') ? location.search.slice(1) : location.search
  );
  const hashRaw = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
  const hashParams = new URLSearchParams(hashRaw.startsWith('?') ? hashRaw.slice(1) : hashRaw);

  const idToken =
    searchParams.get('idToken') ??
    searchParams.get('id_token') ??
    hashParams.get('idToken') ??
    hashParams.get('id_token');
  const accessToken =
    searchParams.get('accessToken') ??
    searchParams.get('access_token') ??
    hashParams.get('accessToken') ??
    hashParams.get('access_token');
  const error = searchParams.get('error') ?? hashParams.get('error');

  const hasToken = Boolean(idToken || accessToken);
  const hasOAuthError = Boolean(
    error &&
      (searchParams.has('state') ||
        hashParams.has('state') ||
        searchParams.has('type') ||
        hashParams.has('type'))
  );

  return {
    idToken,
    accessToken,
    error: hasOAuthError ? error : null,
    hasAuthParams: hasToken || hasOAuthError,
  };
}

export function stripGoogleTokenParamsFromUrl(win: AuthWindowLike | undefined): void {
  if (!win?.location || !win.history?.replaceState) return;
  const keys = ['idToken', 'id_token', 'accessToken', 'access_token', 'state', 'type', 'error'];
  const searchParams = new URLSearchParams(
    win.location.search.startsWith('?') ? win.location.search.slice(1) : win.location.search
  );
  const hashRaw = win.location.hash.startsWith('#') ? win.location.hash.slice(1) : win.location.hash;
  const hashParams = new URLSearchParams(hashRaw);

  let changed = false;
  for (const key of keys) {
    if (searchParams.has(key)) {
      searchParams.delete(key);
      changed = true;
    }
    if (hashParams.has(key)) {
      hashParams.delete(key);
      changed = true;
    }
  }
  if (!changed) return;

  const nextSearch = searchParams.toString();
  const nextHash = hashParams.toString();
  const nextUrl =
    win.location.pathname +
    (nextSearch ? `?${nextSearch}` : '') +
    (nextHash ? `#${nextHash}` : '');
  win.history.replaceState(null, '', nextUrl);
}

async function invokeMedianGoogleLogin(
  loginFn: NonNullable<MedianGoogleAuthNamespace['login']>,
  timeoutMs = 120000
): Promise<MedianGoogleLoginResult> {
  return new Promise<MedianGoogleLoginResult>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('auth/timeout: Google Sign-In timed out waiting for the Android app response.'));
    }, timeoutMs);

    const finishResolve = (res: MedianGoogleLoginResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res ?? {});
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    };

    try {
      const state = `sharp_${Date.now().toString(36)}`;
      const maybePromise = loginFn({
        scope: 'profile email',
        state,
        callback: (res) => finishResolve(res),
      });
      if (
        maybePromise &&
        typeof (maybePromise as Promise<MedianGoogleLoginResult>).then === 'function'
      ) {
        (maybePromise as Promise<MedianGoogleLoginResult>).then(finishResolve, finishReject);
      }
    } catch (err) {
      finishReject(err);
    }
  });
}

export async function completePendingGoogleSignIn<TCredential>(
  deps: Pick<
    AdaptiveAuthDeps<TCredential>,
    'getRedirectResult' | 'createGoogleCredential' | 'signInWithCredential' | 'hasAuthenticatedUser'
  >,
  win: AuthWindowLike | undefined,
  nav?: NavigatorLike | undefined
): Promise<GoogleAuthOutcome | null> {
  const insideMedian = isMedianEnvironment(win, nav);
  const insideMobile = isMobileDevice(nav);
  const hadPendingRedirect = hasPendingRedirect(win);

  const tokenPayload = extractGoogleTokensFromUrl(win?.location);
  if (tokenPayload.hasAuthParams) {
    stripGoogleTokenParamsFromUrl(win);
    clearPendingRedirect(win);
    if (tokenPayload.error) {
      if (deps.hasAuthenticatedUser?.()) {
        return { status: 'signed_in', method: 'url-token' };
      }
      throw new Error(
        classifyGoogleAuthError(tokenPayload.error, { insideMedian, insideMobile }).message
      );
    }
    if (tokenPayload.idToken || tokenPayload.accessToken) {
      const cred = deps.createGoogleCredential(tokenPayload.idToken, tokenPayload.accessToken);
      await deps.signInWithCredential(cred);
      return { status: 'signed_in', method: 'url-token' };
    }
  }

  try {
    const redirectResult = await deps.getRedirectResult();
    clearPendingRedirect(win);
    if (redirectResult?.user || deps.hasAuthenticatedUser?.()) {
      return { status: 'signed_in', method: 'redirect' };
    }
    return null;
  } catch (err) {
    clearPendingRedirect(win);
    // Never surface an error if authentication actually succeeded
    if (deps.hasAuthenticatedUser?.()) {
      return { status: 'signed_in', method: 'redirect' };
    }
    // If no redirect was pending and Firebase threw a benign/cancelled code, clarify cleanly
    if (hadPendingRedirect || extractAuthErrorCode(err)) {
      throw new Error(classifyGoogleAuthError(err, { insideMedian, insideMobile }).message);
    }
    throw new Error(classifyGoogleAuthError(err, { insideMedian, insideMobile }).message);
  }
}

export async function signInWithGoogleAdaptive<TCredential>(
  deps: Pick<
    AdaptiveAuthDeps<TCredential>,
    | 'signInWithPopup'
    | 'signInWithRedirect'
    | 'createGoogleCredential'
    | 'signInWithCredential'
    | 'hasAuthenticatedUser'
  >,
  win: AuthWindowLike | undefined,
  nav: NavigatorLike | undefined,
  options?: { bridgeWaitMs?: number; nativeTimeoutMs?: number }
): Promise<GoogleAuthOutcome> {
  const insideMedian = isMedianEnvironment(win, nav);
  const insideMobile = isMobileDevice(nav);
  const embeddedWebView = isEmbeddedWebView(win, nav);

  const bridge = embeddedWebView
    ? await waitForMedianBridge(win, nav, options?.bridgeWaitMs ?? 1200)
    : getMedianBridge(win);
  const medianGoogleLogin = getMedianGoogleLoginFn(bridge);

  // 1. Primary path inside Median Android/iOS APK when Social Login plugin is enabled
  if (medianGoogleLogin) {
    try {
      const result = await invokeMedianGoogleLogin(
        medianGoogleLogin,
        options?.nativeTimeoutMs ?? 120000
      );
      if (result.error) {
        if (deps.hasAuthenticatedUser?.()) {
          return { status: 'signed_in', method: 'median-native' };
        }
        throw new Error(
          classifyGoogleAuthError(result.error, { insideMedian: true, insideMobile: true }).message
        );
      }
      if (!result.idToken && !result.accessToken) {
        throw new Error(
          classifyGoogleAuthError('auth/invalid-oauth-client-id: Missing Google ID token.', {
            insideMedian: true,
            insideMobile: true,
          }).message
        );
      }
      const credential = deps.createGoogleCredential(
        result.idToken ?? null,
        result.accessToken ?? null
      );
      await deps.signInWithCredential(credential);
      return { status: 'signed_in', method: 'median-native' };
    } catch (err) {
      if (deps.hasAuthenticatedUser?.()) {
        return { status: 'signed_in', method: 'median-native' };
      }
      throw new Error(
        classifyGoogleAuthError(err, { insideMedian: true, insideMobile: true }).message
      );
    }
  }

  // 2. Android, Mobile, and Embedded WebView environments (top-level):
  //    Use signInWithRedirect() so WebView popup blocking/auto-closing never triggers auth/popup-closed-by-user.
  if (shouldUseRedirectForEnvironment(win, nav)) {
    try {
      markPendingRedirect(win);
      await deps.signInWithRedirect();
      return { status: 'redirecting', method: 'redirect' };
    } catch (err) {
      clearPendingRedirect(win);
      if (deps.hasAuthenticatedUser?.()) {
        return { status: 'signed_in', method: 'redirect' };
      }
      throw new Error(classifyGoogleAuthError(err, { insideMedian, insideMobile }).message);
    }
  }

  // 3. Desktop browsers & AI Studio iframe preview: preserve signInWithPopup
  const popupStart = Date.now();
  try {
    await deps.signInWithPopup();
    return { status: 'signed_in', method: 'popup' };
  } catch (err) {
    if (deps.hasAuthenticatedUser?.()) {
      return { status: 'signed_in', method: 'popup' };
    }

    const code = extractAuthErrorCode(err).toLowerCase();
    const popupClosedImmediately =
      code === 'auth/popup-closed-by-user' && Date.now() - popupStart < 900;

    // If popup was blocked or closed instantaneously by a container outside an iframe, fall back once to redirect
    if (
      !isInIframe(win) &&
      !hasPendingRedirect(win, 15000) &&
      (isPopupUnsupportedError(err) || popupClosedImmediately)
    ) {
      try {
        markPendingRedirect(win);
        await deps.signInWithRedirect();
        return { status: 'redirecting', method: 'redirect' };
      } catch (redirectErr) {
        clearPendingRedirect(win);
        if (deps.hasAuthenticatedUser?.()) {
          return { status: 'signed_in', method: 'redirect' };
        }
        throw new Error(
          classifyGoogleAuthError(redirectErr, { insideMedian, insideMobile }).message
        );
      }
    }

    throw new Error(classifyGoogleAuthError(err, { insideMedian, insideMobile }).message);
  }
}

export async function signOutGoogleAdaptive(
  signOutFn: () => Promise<void>,
  win: AuthWindowLike | undefined
): Promise<void> {
  clearPendingRedirect(win);
  await signOutFn();
  const logoutFn = getMedianGoogleLogoutFn(getMedianBridge(win));
  if (logoutFn) {
    try {
      await logoutFn();
    } catch {
      // Ignore optional native logout failures after Firebase session clearance
    }
  }
}
